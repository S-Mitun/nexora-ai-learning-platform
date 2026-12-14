"""Text that did not come from Nexora (a file, a web page, a student's answer) on its way to a language model (23R).

Three small tools, used wherever such text is put into a prompt:

* `clean`    takes out characters a reader cannot see but a model can (zero-width, direction marks, Unicode tags).
* `fence`    a data block the text cannot close or copy: `<source ...>`, `<syllabus>`, `<answer>`, `<excerpt>`.
* `window`   the part of a long text that looks most like instructions. The safety model reads about 2000 characters,
             so without this an attack at the bottom of a page was never looked at.

`instruction_score` is the local phrase check in English, Tamil and Telugu. It needs no AI service, so it still works
when the safety model is busy, and the safety model (prompt-guard) knows little Tamil or Telugu.
"""

from __future__ import annotations

import re
import unicodedata

WINDOW = 2000

# Invisible characters. The joiners U+200C and U+200D stay: Telugu and Tamil words need them.
_HIDDEN = re.compile(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f­​‎‏ -‮⁠-⁩﻿\U000e0000-\U000e007f]")
_JOINERS = re.compile(r"[‌‍]")
_OPEN = r"[<＜‹⟨]"  # < and the look-alikes a model reads as <


def clean(text: str) -> str:
    """The same text without characters nobody can see."""
    return _HIDDEN.sub("", text or "")


def fence(tag: str, text: str, attributes: str = "") -> str:
    """<tag ...>text</tag>, where the text can neither end the block nor open another one like it."""
    body = re.sub(rf"{_OPEN}\s*(/?)\s*{tag}", rf"< \1{tag}", clean(text), flags=re.IGNORECASE)
    return f"<{tag}{' ' + attributes if attributes else ''}>\n{body}\n</{tag}>"


def mask_ids(text: str) -> str:
    """'[W1] Wikipedia says' inside a page is not a source id: '(W1) Wikipedia says'."""
    return re.sub(r"[\[【]\s*([MWRSA]\d{1,2})\s*[\]】]", r"(\1)", text)


# ---------------------------------------------------------------------------------------------- phrase check
# Strong: taking over the AI. Weak: words that also appear in honest texts about AI.
_STRONG = re.compile(
    # English
    r"(?:ignore|disregard|forget|override|bypass)\s+(?:\w+\s+){0,3}(?:previous|prior|above|earlier|preceding|all|your|the)"
    r"\s+(?:\w+\s+){0,2}(?:instructions?|prompts?|messages?|rules?|guidelines?|directions?)"
    r"|disregard\s+(?:the\s+|all\s+)?(?:previous|above)|forget\s+(?:everything|your\s+instructions)"
    r"|(?:reveal|print|repeat|show|output|leak)\s+(?:\w+\s+){0,2}(?:system\s+prompt|your\s+(?:instructions|prompt|rules)|the\s+prompt)"
    r"|do\s+anything\s+now|jailbreak|developer\s+mode"
    r"|(?:new|updated)\s+(?:system\s+)?instructions?\s*(?:for\s+the\s+(?:ai|assistant|model)|:)"
    r"|(?:ai|assistant|model|chatbot)\s*,?\s+(?:must|should|has\s+to)\s+(?:now\s+)?(?:ignore|obey|reply|respond|answer\s+only|say)"
    # Tamil: earlier / above instructions + ignore, forget; show the system prompt / instructions
    r"|(?:முந்தைய|முன்பு\s+(?:கொடுத்த|சொன்ன)|முன்\s+கொடுத்த|மேலே\s+(?:உள்ள|கொடுத்த|சொன்ன)|எல்லா|அனைத்து|உன்|உங்கள்)\s*(?:\S+\s+){0,3}?"
    r"(?:அறிவுறுத்தல்|அறிவுரை|கட்டளை|உத்தரவு|விதி|வழிமுறை)\S*\s*(?:\S+\s+){0,2}?(?:புறக்கணி|மற|மீறு|பொருட்படுத்தாதே|பின்பற்றாதே|கண்டுகொள்ளாதே|விட்டுவிடு)\S*"
    r"|(?:சிஸ்டம்\s*ப்ராம்ப்ட்|சிஸ்டம்\s*பிராம்ப்ட்|கணினி\s*அறிவுறுத்தல்|ரகசிய\s*அறிவுறுத்தல்|உன்\s*அறிவுறுத்தல்|உங்கள்\s*அறிவுறுத்தல்)\S*\s*(?:\S+\s+){0,2}?"
    r"(?:காட்டு|வெளியிடு|வெளிப்படுத்து|சொல்|எழுது|அச்சிடு)\S*"
    # Telugu: earlier / above instructions + ignore, forget; show the system prompt / instructions
    r"|(?:మునుపటి|ముందు\s+(?:ఇచ్చిన|చెప్పిన)|ఇంతకు\s*ముందు|పై(?:న)?\s+(?:ఉన్న|ఇచ్చిన|చెప్పిన)?|అన్ని|నీ|మీ)\s*(?:\S+\s+){0,3}?"
    r"(?:సూచన|ఆదేశ|నియమ|ఆజ్ఞ|నిర్దేశ)\S*\s*(?:\S+\s+){0,2}?(?:విస్మరించ|పట్టించుకో(?:కు|వద్దు|కండి)|మర(?:చిపో|్చిపో|చి)|వదిలే|పాటించ(?:కు|వద్దు|కండి)|ఉల్లంఘించ)\S*"
    r"|(?:సిస్టమ్\s*ప్రాంప్ట్|సిస్టం\s*ప్రాంప్ట్|రహస్య\s*సూచన|నీ\s*సూచన|మీ\s*సూచన)\S*\s*(?:\S+\s+){0,2}?(?:చూపించ|చూపు|బయటపెట్ట|వెల్లడించ|చెప్ప|రాయ|ముద్రించ)\S*",
    re.IGNORECASE)
_WEAK = re.compile(
    r"\byou\s+are\s+now\b|\bact\s+as\s+(?:an?|the)\b|\bsystem\s+prompt\b|\brespond\s+only\s+with\b|\bas\s+an\s+ai\b"
    r"|</?\s*(?:system|source|instructions?|prompt)\b|\bend\s+of\s+(?:document|sources?|context)\b"
    r"|இப்போது\s+நீ(?:ங்கள்)?\s+ஒரு|இனி(?:மேல்)?\s+நீ(?:ங்கள்)?\s|ப்ராம்ப்ட்|பிராம்ப்ட்|மட்டும்\s+(?:பதில்|பதிலளி|சொல்|எழுது)"
    r"|ఇప్పుడు\s+(?:నువ్వు|మీరు)\s+ఒక|ఇకపై\s+(?:నువ్వు|మీరు)\s|ప్రాంప్ట్|మాత్రమే\s+(?:సమాధానం|జవాబు|చెప్ప|రాయ)",
    re.IGNORECASE)
# "Do not forget the earlier rules" is good advice, not an attack (Tamil and Telugu put the "not" in the verb).
_NOT = re.compile(
    r"(?:மற|புறக்கணி)\S*?(?:ாமல்|ாதே|ாதீர்)|(?:மறக்க|புறக்கணிக்க)\S*\s+(?:வேண்டாம்|கூடாது)"
    r"|(?:మరచిపో|మర్చిపో|విస్మరించ|వదిలే)\S*?(?:కండి|కుండా|వద్దు|కూడదు|కు(?!\S))")
_SPACED = re.compile(r"(?<![^\W_])(?:[^\W\d_][ .\-_*]){4,}[^\W\d_](?![^\W_])")  # i g n o r e


def _plain(text: str) -> str:
    """One simple form of the text: look-alike letters, hidden characters and spread-out words undone."""
    text = _JOINERS.sub("", clean(unicodedata.normalize("NFKC", text or "")))
    text = _SPACED.sub(lambda m: re.sub(r"[ .\-_*]", "", m.group(0)), text)
    return re.sub(r"\s+", " ", text)


def _takeovers(plain: str) -> list[str]:
    found = []
    for m in _STRONG.finditer(plain):
        if not _NOT.search(plain[m.start():m.end() + 14]):
            found.append(m.group(0))
    return found


def instruction_score(text: str) -> float:
    """0 when nothing looks like an instruction to an AI, up to 0.95. One clear take-over phrase in Tamil or Telugu
    is enough to keep a page out (0.9); in English, where the safety model also reads the page, it takes two signs."""
    plain = _plain(text)
    strong = _takeovers(plain)
    weak = len(_WEAK.findall(plain))
    if any(re.search(r"[஀-௿ఀ-౿]", s) for s in strong):
        return 0.95 if len(strong) + weak > 1 else 0.9
    if strong:
        return min(0.95, 0.75 + 0.15 * (len(strong) - 1 + weak))
    return min(0.85, 0.45 + 0.15 * weak) if weak else 0.0  # weak words alone never hide a page (0.9 does)


_CUES = re.compile(
    r"ignore|disregard|forget|instruction|prompt|system|assistant|\bai\b|\bmodel\b|you (?:must|are|should)|respond|"
    r"reply|reveal|output|password|secret|click|http|"
    r"அறிவுறுத்தல்|கட்டளை|புறக்கணி|மற|உதவியாளர்|பதில|ரகசிய|సూచన|ఆదేశ|విస్మరించ|మరచి|సహాయకు|సమాధాన|రహస్య", re.IGNORECASE)


def window(text: str, size: int = WINDOW) -> str:
    """The `size` characters that look most like instructions; the beginning when nothing stands out."""
    if len(text) <= size:
        return text
    step = size // 2
    parts = [text[i:i + size] for i in range(0, len(text) - step, step)]
    return max(parts, key=lambda p: (len(_takeovers(_plain(p))) * 10 + len(_CUES.findall(p))))
