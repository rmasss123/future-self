import asyncio
import json

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sse_starlette.sse import EventSourceResponse

from models import SessionStart, ChatMessage
from database import create_session, save_message, get_session, get_messages
from agents import stream_initial_response, stream_chat_response, INITIAL_USER_MESSAGE

app = FastAPI(title="Regret Minimizer API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.post("/session/start")
async def start_session(data: SessionStart):
    session_id = await create_session(data.name, data.age, data.dilemma)
    return {"session_id": session_id}


@app.get("/session/{session_id}/stream")
async def stream_session(session_id: str):
    session = await get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    async def event_generator():
        queue: asyncio.Queue = asyncio.Queue()

        async def run_agent(age_label: str):
            full_content: list[str] = []
            try:
                async for chunk in stream_initial_response(session, age_label):
                    full_content.append(chunk)
                    await queue.put({"agent": age_label, "content": chunk, "done": False})
            except Exception as exc:
                print(f"[agent {age_label}] error: {exc}")
            finally:
                if full_content:
                    # Persist the seed user prompt so chat history is coherent
                    await save_message(session_id, age_label, "user", INITIAL_USER_MESSAGE)
                    await save_message(session_id, age_label, "assistant", "".join(full_content))
                await queue.put({"agent": age_label, "content": "", "done": True})

        tasks = [
            asyncio.create_task(run_agent("30")),
            asyncio.create_task(run_agent("45")),
            asyncio.create_task(run_agent("80")),
        ]

        completed = 0
        while completed < 3:
            item = await queue.get()
            yield {"data": json.dumps(item)}
            if item["done"]:
                completed += 1

        await asyncio.gather(*tasks, return_exceptions=True)

    return EventSourceResponse(event_generator())


@app.post("/session/{session_id}/chat")
async def chat_session(session_id: str, data: ChatMessage):
    if data.future_self not in ("30", "45", "80"):
        raise HTTPException(status_code=400, detail="future_self must be '30', '45', or '80'")

    session = await get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    # Snapshot history before adding the new user turn
    prior_messages = await get_messages(session_id)

    # Persist the user message
    await save_message(session_id, data.future_self, "user", data.message)

    async def generate():
        full_response: list[str] = []
        try:
            async for chunk in stream_chat_response(session, data.future_self, prior_messages, data.message):
                full_response.append(chunk)
                yield chunk
        finally:
            if full_response:
                await save_message(session_id, data.future_self, "assistant", "".join(full_response))

    return StreamingResponse(
        generate(),
        media_type="text/plain",
        headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache"},
    )


@app.get("/session/{session_id}")
async def get_session_data(session_id: str):
    session = await get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    messages = await get_messages(session_id)
    return {**session, "messages": messages}
