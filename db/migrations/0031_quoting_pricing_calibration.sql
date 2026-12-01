-- Migration 0031: Quoting & Pricing Calibration + OK25 Labor Alignment
-- Strictly additive/idempotent UPDATEs for Dansk Byg & Renovering ApS (tenant 11111111-1111-4111-8111-111111111111).
-- Fixes:
--   1. Ceramic tile waste factor on bath_tiles (STK-BAD-FLS): 0.10 -> 0.15 (1.15 tile benchmark).
--   2. OK25 SH/Fritvalg rates on labor_roles (0.1570 DI/3F, 0.1600 VVS, 0.1620 El) to match OK25 engine presets.
--   3. Fleet dispatch rule on trade-01 / trade-02 (trips_base: 0, trips_per_unit: 0.125 so 1-8h = 1 trip, not 2).
--   4. Market-calibrated hours/margins for trade-01, trade-02, callout-urgent, proj-extension, proj-renovation.
--   5. Aligns callout-urgent inclusions copy with billed 2.0h emergency response and adds proj-renovation to pricing_catalog.

BEGIN;

-- 1. Ceramic tile waste benchmark (15% instead of 10%)
UPDATE public.supplier_materials
   SET default_waste_pct = 0.1500,
       updated_at = now()
 WHERE tenant_id = '11111111-1111-4111-8111-111111111111'
   AND canonical_category = 'bath_tiles'
   AND supplier_sku = 'STK-BAD-FLS';

-- 2. Align labor_roles SH/Fritvalg to OK25 collective agreement baselines
UPDATE public.labor_roles
   SET sh_fritvalg_pct = CASE role_code
         WHEN 'tomrer_svend' THEN 0.1570
         WHEN 'murer_svend' THEN 0.1570
         WHEN 'vvs_autoriseret' THEN 0.1600
         WHEN 'el_autoriseret' THEN 0.1620
         ELSE sh_fritvalg_pct
       END,
       updated_at = now()
 WHERE tenant_id = '11111111-1111-4111-8111-111111111111'
   AND role_code IN ('tomrer_svend', 'murer_svend', 'vvs_autoriseret', 'el_autoriseret');

-- 3. Fix double-trip dispatch bug & service-call margin on hourly trades (trade-01, trade-02)
UPDATE public.trade_job_templates
   SET fleet_rules = '{"vehicle_class": "servicevogn_standard", "trips_base": 0, "trips_per_unit": 0.125, "default_roundtrip_km": 22}'::jsonb,
       target_gross_margin_override = 0.1600,
       updated_at = now()
 WHERE tenant_id = '11111111-1111-4111-8111-111111111111'
   AND catalog_item_id IN ('trade-01', 'trade-02');

-- 4. Calibrate emergency callout (callout-urgent) and align 2.0h copy with labor_rules
UPDATE public.trade_job_templates
   SET fleet_rules = '{"vehicle_class": "servicevogn_standard", "trips_base": 1, "trips_per_unit": 0, "default_roundtrip_km": 30}'::jsonb,
       target_gross_margin_override = 0.1500,
       inclusions_da = 'Akut udrykningsgebyr, servicevogn, første 2 timers skadesikring samt midlertidig afdækning/tætning.',
       updated_at = now()
 WHERE tenant_id = '11111111-1111-4111-8111-111111111111'
   AND catalog_item_id = 'callout-urgent';

-- 5. Calibrate proj-extension carpenter hours (crew_size=2 multiplies base+per_unit) to 2025-2026 Storkøbenhavn 21k-31k kr./m²
UPDATE public.trade_job_templates
   SET labor_rules = '[
         {"role_code": "tomrer_svend", "hours_base": 20, "hours_per_unit": 3.0, "crew_size": 2},
         {"role_code": "murer_svend", "hours_base": 24, "hours_per_unit": 2.4, "crew_size": 1},
         {"role_code": "el_autoriseret", "hours_base": 16, "hours_per_unit": 0.9, "crew_size": 1},
         {"role_code": "vvs_autoriseret", "hours_base": 12, "hours_per_unit": 0.6, "crew_size": 1}
       ]'::jsonb,
       updated_at = now()
 WHERE tenant_id = '11111111-1111-4111-8111-111111111111'
   AND catalog_item_id = 'proj-extension';

-- 6. Calibrate proj-renovation carpenter hours (crew_size=2) to 2025-2026 Storkøbenhavn 9.5k-14.5k kr./m²
UPDATE public.trade_job_templates
   SET labor_rules = '[
         {"role_code": "tomrer_svend", "hours_base": 16, "hours_per_unit": 1.6, "crew_size": 2},
         {"role_code": "el_autoriseret", "hours_base": 14, "hours_per_unit": 1.0, "crew_size": 1}
       ]'::jsonb,
       updated_at = now()
 WHERE tenant_id = '11111111-1111-4111-8111-111111111111'
   AND catalog_item_id = 'proj-renovation';

-- 7. Align pricing_catalog callout-urgent copy (2 timer) and ensure proj-renovation has structured m² bracket
UPDATE public.tenants t
   SET pricing_catalog = (
     SELECT jsonb_agg(
       CASE item->>'id'
         WHEN 'callout-urgent' THEN item || '{"unit":"akut udrykning inkl. moms og 2 timers sikring (typisk 4.200 - 6.800 kr.)"}'::jsonb
         WHEN 'proj-renovation' THEN item || '{"price_dkk":12000,"unit":"kr. pr. kvadratmeter inkl. moms (typisk 9.500 - 14.500 kr./m²)","estimate_model":"per_square_meter","estimate_min_dkk":9500,"estimate_max_dkk":14500,"vat_included":true}'::jsonb
         ELSE item
       END ORDER BY ordinality
     )
     FROM jsonb_array_elements(t.pricing_catalog) WITH ORDINALITY AS entries(item, ordinality)
   )
 WHERE t.id = '11111111-1111-4111-8111-111111111111'
   AND jsonb_typeof(t.pricing_catalog) = 'array';

COMMIT;
