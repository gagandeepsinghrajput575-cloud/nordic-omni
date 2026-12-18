from services.retrieval import voice_facts
from agents.customer_agent import _price_block


def test_voice_facts_do_not_publish_memory_or_pending_settings():
    categories = ("workspace_doc", "owner_memory", "pending_ai_confirmation",
                  "quote_measurement_preference", "unknown")
    rows = [dict(title="badeværelse", category=c, content="private") for c in categories]
    rows += [dict(title="hours", category="policy", content="rule"),
             dict(title="Badeværelser", category="service", content="bath"),
             dict(title="Tag", category="faq", content="roof")]
    assert [r["content"] for r in voice_facts(rows, "bathroom")] == ["rule", "bath"]
    assert not voice_facts([], "bathroom")
    research = dict(category="researched_resource", title="Tag", content="roof")
    assert not voice_facts([research])
    assert voice_facts([research], "roof") == [research]


def test_price_lookup_uses_query_and_consumer_price():
    items = [dict(service="Tømrer", price_dkk=200)] * 50
    items += [dict(service="Varmepumpe", price_dkk=895, vat_included=False, unit="time ekskl. moms")]
    result = _price_block({"pricing_catalog": items}, "heat pump")
    assert "1.118,75 DKK" in result
    assert "Tømrer" not in result and "ekskl" not in result
    assert "0 DKK" not in _price_block({"pricing_catalog": [dict(service="Test")]})
