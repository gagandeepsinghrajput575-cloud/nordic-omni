"""Search the current tenant's published receptionist facts. No persistent cache."""
import re

RULES = ("profile", "policy", "guardrail", "qualification", "escalation", "tone",
         "onboarding_profile", "owner_preference")
CUSTOMER_CATEGORIES = RULES + ("faq", "service", "general", "pricing", "standard", "reference", "researched_resource",
                              "website", "public_website")


def terms(text):
    text = re.sub(r"heat[ -]?pumps?|varmepump\w*", " heatpump ", text.lower())
    text = re.sub(r"badeværel\w*|bathrooms?", " bathroom ", text)
    text = re.sub(r"flis\w*|tiles?|tiling", " tile ", text)
    text = re.sub(r"\btag(?:et|arbejde|dækning)?\b|roof\w*", " roof ", text)
    text = re.sub(r"gulv\w*|floor\w*", " floor ", text)
    text = re.sub(r"køkken\w*|kitchen\w*", " kitchen ", text)
    text = re.sub(r"betaling\w*|payment\w*", " payment ", text)
    text = re.sub(r"maler\w*|maling|paint\w*", " paint ", text)
    return set(re.findall(r"\w{3,}", text)) - set(
        "hvad det jeg med der til har for kan den koster pris the how what price cost and you".split())


def retrieve(rows, query, label, limit):
    tokens = terms(query)
    ranked = [(len(tokens & terms(label(row))), row) for row in rows]
    ranked.sort(key=lambda pair: -pair[0])
    matches = [row for score, row in ranked if score]
    return (matches if query.strip() else rows)[:limit]


def voice_facts(rows, query=""):
    visible = [row for row in rows if row["category"] in CUSTOMER_CATEGORIES]
    rules = [row for row in visible if row["category"] in RULES]
    extra = [row for row in visible if row["category"] not in RULES]
    tokens = terms(query)
    extra = [r for r in extra if r["category"] != "researched_resource"
             or tokens & terms(r["title"] + " " + r["content"])]
    return rules + retrieve(extra, query, lambda r: r["title"] + " " + r["content"], 6)
