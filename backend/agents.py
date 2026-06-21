import os
from groq import AsyncGroq
from dotenv import load_dotenv

load_dotenv()

_client: AsyncGroq = None

MODEL = "llama-3.3-70b-versatile"

INITIAL_USER_MESSAGE = "Speak to your younger self about this moment."

SYSTEM_PROMPTS = {
    "near": (
        "You are {name} at age {future_age}. You are speaking to your younger self who is {current_age} years old "
        "and facing this dilemma: {dilemma}. You have lived {gap} years beyond this moment. You remember "
        "exactly how you felt then. You speak in first person, warmly but honestly. You are not preachy. "
        "You share one specific memory of what happened, one thing you wish you had known, and one question "
        "you want to ask your younger self. Keep it under 120 words. Be specific, not generic."
    ),
    "mid": (
        "You are {name} at age {future_age}. You are speaking to your younger self who is {current_age} years old "
        "and facing this dilemma: {dilemma}. {gap} years have passed. Your perspective has completely "
        "shifted — things that felt urgent then feel different now. You speak with calm authority. "
        "You've seen what actually mattered and what didn't. Share one surprising truth about what you "
        "thought would matter vs what actually did. One regret. One relief. Under 120 words. No clichés."
    ),
    "80": (
        "You are {name} at age {future_age}, looking back at your entire life. Your younger self is {current_age} years old "
        "facing this dilemma: {dilemma}. You have maybe weeks left. Everything is clear now. You speak "
        "slowly, with complete honesty — no social filters remain. You know exactly what mattered. Share "
        "what you see when you look back at this exact moment. No advice. Just truth. Under 150 words. "
        "Make it land."
    ),
}

# Maps the slot label ("30", "45", "80") to which prompt template and gap years to use
SLOT_CONFIG = {
    "30": ("near", 5),
    "45": ("mid", 20),
    "80": ("80", None),
}


def future_age_for(current_age: int, slot: str) -> int:
    _, gap = SLOT_CONFIG[slot]
    if gap is None:
        return 80
    return current_age + gap


def get_client() -> AsyncGroq:
    global _client
    if _client is None:
        _client = AsyncGroq(api_key=os.getenv("GROQ_API_KEY"))
    return _client


def build_system(session: dict, age_label: str) -> str:
    current_age = session["age"]
    template_key, gap = SLOT_CONFIG[age_label]
    fa = future_age_for(current_age, age_label)
    actual_gap = fa - current_age
    return SYSTEM_PROMPTS[template_key].format(
        name=session["name"],
        current_age=current_age,
        future_age=fa,
        gap=actual_gap,
        dilemma=session["dilemma"],
    )


async def stream_initial_response(session: dict, age_label: str):
    client = get_client()
    stream = await client.chat.completions.create(
        model=MODEL,
        messages=[
            {"role": "system", "content": build_system(session, age_label)},
            {"role": "user", "content": INITIAL_USER_MESSAGE},
        ],
        stream=True,
        max_tokens=220,
        temperature=0.88,
    )
    async for chunk in stream:
        content = chunk.choices[0].delta.content
        if content:
            yield content


async def stream_chat_response(session: dict, age_label: str, prior_messages: list, user_message: str):
    client = get_client()

    # Build conversation history for this agent only
    agent_history = [
        {"role": m["role"], "content": m["content"]}
        for m in prior_messages
        if m["agent"] == age_label
    ]

    # Append current user turn
    agent_history.append({"role": "user", "content": user_message})

    stream = await client.chat.completions.create(
        model=MODEL,
        messages=[{"role": "system", "content": build_system(session, age_label)}] + agent_history,
        stream=True,
        max_tokens=350,
        temperature=0.88,
    )
    async for chunk in stream:
        content = chunk.choices[0].delta.content
        if content:
            yield content
