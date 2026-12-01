-- Migration 0032: Single-Room Renovation & Cosmetic Bathroom Refresh Templates
-- Strictly additive & idempotent for Dansk Byg & Renovering ApS (Storkøbenhavn 2025-2026).

BEGIN;

-- 1. Add calibrated supplier materials for single-room renovation and cosmetic bathroom refresh
INSERT INTO public.supplier_materials (
    tenant_id, supplier_name, supplier_sku, canonical_category, name,
    base_unit, pack_quantity, list_price_ex_vat_dkk, discount_pct, default_waste_pct
)
VALUES
    (
        '11111111-1111-4111-8111-111111111111',
        'Stark',
        'STK-ROOM-FLR',
        'room_flooring',
        'Standard Træ-/Laminatgulv, Underlag & Fodpaneler',
        'm2',
        1.0000,
        420.00,
        0.1800,
        0.1000
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'Stark',
        'STK-ROOM-PNT',
        'room_paint_wall',
        'Spartel, Filt, Væg-/Loftmaling & Afdækning',
        'm2',
        1.0000,
        185.00,
        0.1800,
        0.1000
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'Brødrene Dahl',
        'BD-BATH-REF',
        'bath_refresh_kit',
        'Badeværelse Opfriskningspakke (Møbel, armatur, spejl, silikone & vådrumsmaling)',
        'stk',
        1.0000,
        14500.00,
        0.2000,
        0.0500
    )
ON CONFLICT (tenant_id, supplier_name, supplier_sku, effective_from) DO NOTHING;

-- 2. Add parametric templates for single-room renovation (proj-room) and light bathroom refresh (proj-bath-refresh)
INSERT INTO public.trade_job_templates (
    tenant_id, catalog_item_id, name, trade_type, pricing_unit, vat_mode,
    default_scope_value, min_scope_value, max_scope_value,
    bom_material_rules, labor_rules, fleet_rules, subcontractor_rules,
    curing_days_base, lead_time_days_base, inclusions_da, exclusions_da,
    risk_adders, emergency_supported, min_charge_ex_vat_dkk, target_gross_margin_override
)
VALUES
    (
        '11111111-1111-4111-8111-111111111111',
        'proj-room',
        'Værelsesrenovering / Enkelt Rum (gulv, vægge, loft & maling)',
        'cosmetic',
        'm2',
        'inc_vat',
        16.00, 6.00, 80.00,
        '[
          {"canonical_category": "room_flooring", "qty_base": 0, "qty_per_unit": 1.0},
          {"canonical_category": "room_paint_wall", "qty_base": 0, "qty_per_unit": 1.0}
        ]'::jsonb,
        '[
          {"role_code": "tomrer_svend", "hours_base": 8, "hours_per_unit": 1.35, "crew_size": 1}
        ]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 3, "trips_per_unit": 0.1, "default_roundtrip_km": 26}'::jsonb,
        '[]'::jsonb,
        1, 3,
        'Afdækning, nedtagning af gammelt gulv/lister, nyt standardgulv, spartling, maling af vægge/loft og nye fodpaneler.',
        'Flytning af vægge, større el-/VVS-ændringer, opretning af skæve bjælkelag og specialgulve (sildeben/massivt egetræ).',
        '[
          {"key": "uneven_subfloor", "label_da": "Opretning/nivellering af skævt undergulv før gulvlægning", "min_ex_vat_dkk": 4500, "max_ex_vat_dkk": 11000, "extra_days": 2},
          {"key": "hidden_damp_mold", "label_da": "Skjult fugt eller revner bag tapet/vægbeklædning", "min_ex_vat_dkk": 5500, "max_ex_vat_dkk": 14000, "extra_days": 2}
        ]'::jsonb,
        false, 14000.00, 0.2800
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'proj-bath-refresh',
        'Let Opfriskning af Badeværelse (møbel, armatur, fuger & maling — uden ny vådrumssikring)',
        'cosmetic',
        'fixed',
        'inc_vat',
        1.00, 1.00, 1.00,
        '[{"canonical_category": "bath_refresh_kit", "qty_base": 1, "qty_per_unit": 0}]'::jsonb,
        '[
          {"role_code": "tomrer_svend", "hours_base": 8, "hours_per_unit": 0, "crew_size": 1},
          {"role_code": "vvs_autoriseret", "hours_base": 6, "hours_per_unit": 0, "crew_size": 1},
          {"role_code": "murer_svend", "hours_base": 8, "hours_per_unit": 0, "crew_size": 1}
        ]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 3, "trips_per_unit": 0, "default_roundtrip_km": 26}'::jsonb,
        '[]'::jsonb,
        1, 3,
        'Udskiftning af badeværelsesmøbel, armatur og spejl, nye silikonefuger, pletreparation og vådrumsmaling af loft/vægge.',
        'Nedbrydning af fliser, ny BR18 vådrumssikring, flytning af afløb/rør og reparation af skjulte fugtskader.',
        '[
          {"key": "hidden_moisture_rot", "label_da": "Skjult fugt bag eksisterende fliser eller utæt afløb (kræver fuld renovering)", "min_ex_vat_dkk": 18000, "max_ex_vat_dkk": 36000, "extra_days": 5}
        ]'::jsonb,
        false, 28000.00, 0.2800
    )
ON CONFLICT (tenant_id, catalog_item_id) DO UPDATE SET
    name = EXCLUDED.name,
    trade_type = EXCLUDED.trade_type,
    pricing_unit = EXCLUDED.pricing_unit,
    vat_mode = EXCLUDED.vat_mode,
    default_scope_value = EXCLUDED.default_scope_value,
    min_scope_value = EXCLUDED.min_scope_value,
    max_scope_value = EXCLUDED.max_scope_value,
    bom_material_rules = EXCLUDED.bom_material_rules,
    labor_rules = EXCLUDED.labor_rules,
    fleet_rules = EXCLUDED.fleet_rules,
    subcontractor_rules = EXCLUDED.subcontractor_rules,
    curing_days_base = EXCLUDED.curing_days_base,
    lead_time_days_base = EXCLUDED.lead_time_days_base,
    inclusions_da = EXCLUDED.inclusions_da,
    exclusions_da = EXCLUDED.exclusions_da,
    risk_adders = EXCLUDED.risk_adders,
    emergency_supported = EXCLUDED.emergency_supported,
    min_charge_ex_vat_dkk = EXCLUDED.min_charge_ex_vat_dkk,
    target_gross_margin_override = EXCLUDED.target_gross_margin_override,
    updated_at = now();

-- 3. Add proj-room and proj-bath-refresh to pricing_catalog idempotently
UPDATE public.tenants
   SET pricing_catalog = pricing_catalog || '[
     {
       "id": "proj-room",
       "service": "Værelsesrenovering / Enkelt Rum (gulv, vægge, loft & maling)",
       "price_dkk": 2300,
       "unit": "kr. pr. kvadratmeter inkl. moms (typisk 1.800 - 2.800 kr./m²)",
       "estimate_model": "per_square_meter",
       "estimate_min_dkk": 1800,
       "estimate_max_dkk": 2800,
       "vat_included": true
     }
   ]'::jsonb
 WHERE id = '11111111-1111-4111-8111-111111111111'
   AND jsonb_typeof(pricing_catalog) = 'array'
   AND NOT EXISTS (
     SELECT 1 FROM jsonb_array_elements(pricing_catalog) elem
      WHERE elem->>'id' = 'proj-room'
   );

UPDATE public.tenants
   SET pricing_catalog = pricing_catalog || '[
     {
       "id": "proj-bath-refresh",
       "service": "Let Opfriskning af Badeværelse (møbel, armatur, fuger & maling)",
       "price_dkk": 48000,
       "unit": "vejledende opfriskning inkl. moms (typisk 38.000 - 58.000 kr.)",
       "estimate_model": "fixed",
       "estimate_min_dkk": 38000,
       "estimate_max_dkk": 58000,
       "vat_included": true
     }
   ]'::jsonb
 WHERE id = '11111111-1111-4111-8111-111111111111'
   AND jsonb_typeof(pricing_catalog) = 'array'
   AND NOT EXISTS (
     SELECT 1 FROM jsonb_array_elements(pricing_catalog) elem
      WHERE elem->>'id' = 'proj-bath-refresh'
   );

COMMIT;
