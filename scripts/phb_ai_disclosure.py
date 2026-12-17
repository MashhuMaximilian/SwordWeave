"""Creator-approved credit context, authored before PDF extraction.

The creator's 19 October 2026 request distinguishes system/UI authorship,
implementation assistance and AI-led artwork direction. Keep this disclosure
with the credits when composing later books; it grants no additional rights.
"""

TITLE = "A note from the creator / AI and this alpha"
PARAGRAPHS = (
    "AI was used in creating the SwordWeave platform, these books and their artwork. "
    "I am not a programmer by trade. The system’s design, and the platform’s UI "
    "and UX, are my own. For implementation, AI was mostly a set of extra arms: "
    "a tool I could work with, like a hammer or a sword. It also reasoned through "
    "and solved programming problems; that contribution deserves acknowledgement.",
    "For the book illustrations and heritage artwork, AI took the lead in art "
    "direction as well as creating the images. The aesthetic of the profile "
    "images was its proposal, and it clicked for me on the first try. I explored "
    "some alternatives, but kept returning to that first direction because I "
    "loved it. I want to give credit where it is due.",
    "This alpha is a one-person project. I chose to get it into people’s hands "
    "for feedback and play rather than spend many more months producing the "
    "books. I do not currently have the funds to hire artists. My hope for v1.0 "
    "is to involve more people across the system, platform, writing, design "
    "and artwork. For now, this is what I can make and share, with AI’s help. "
    "Thank you for giving it a place at your table.",
)


def disclosure_blocks():
    return [{"kind": "heading", "text": TITLE}, *[
        {"kind": "para", "text": text} for text in PARAGRAPHS
    ]]
