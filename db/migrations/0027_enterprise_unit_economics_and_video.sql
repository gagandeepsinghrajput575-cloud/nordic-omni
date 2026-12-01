-- Migration 0027: Enterprise Unit Economics Cost Ledger, Cost Document Ingestion,
-- Realistic Time/Risk Estimations, and Multimodal Video Inspection.
-- Strictly additive DDL with full RLS isolation and tenant immutability.

BEGIN;

-- 1. Active economic profile per tenant (target margins, VAT, markups, productivity)
CREATE TABLE IF NOT EXISTS public.tenant_economic_profiles (
    id                                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    version                             INTEGER NOT NULL DEFAULT 1,
    is_active                           BOOLEAN NOT NULL DEFAULT true,
    currency                            CHAR(3) NOT NULL DEFAULT 'DKK',
    vat_rate                            NUMERIC(5,4) NOT NULL DEFAULT 0.2500 CHECK (vat_rate >= 0 AND vat_rate <= 0.5),
    default_target_gross_margin         NUMERIC(5,4) NOT NULL DEFAULT 0.3200 CHECK (default_target_gross_margin >= 0 AND default_target_gross_margin < 0.90),
    default_material_markup_pct         NUMERIC(6,4) NOT NULL DEFAULT 0.1500 CHECK (default_material_markup_pct >= 0 AND default_material_markup_pct <= 2.0),
    default_waste_factor_pct            NUMERIC(5,4) NOT NULL DEFAULT 0.0800 CHECK (default_waste_factor_pct >= 0 AND default_waste_factor_pct <= 0.5),
    default_subcontractor_markup_pct    NUMERIC(6,4) NOT NULL DEFAULT 0.1000 CHECK (default_subcontractor_markup_pct >= 0 AND default_subcontractor_markup_pct <= 1.0),
    overhead_allocation_pct             NUMERIC(5,4) NOT NULL DEFAULT 0.0600 CHECK (overhead_allocation_pct >= 0 AND overhead_allocation_pct <= 0.5),
    default_contingency_pct             NUMERIC(5,4) NOT NULL DEFAULT 0.1200 CHECK (default_contingency_pct >= 0 AND default_contingency_pct <= 0.5),
    uncertainty_band_pct                NUMERIC(5,4) NOT NULL DEFAULT 0.1000 CHECK (uncertainty_band_pct >= 0.02 AND uncertainty_band_pct <= 0.4),
    billable_hours_per_day              NUMERIC(5,2) NOT NULL DEFAULT 6.50 CHECK (billable_hours_per_day > 0 AND billable_hours_per_day <= 16),
    emergency_overtime_multiplier       NUMERIC(4,2) NOT NULL DEFAULT 2.00 CHECK (emergency_overtime_multiplier >= 1.0 AND emergency_overtime_multiplier <= 4.0),
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, version)
);
CREATE INDEX IF NOT EXISTS idx_tenant_economic_profiles_active
    ON public.tenant_economic_profiles (tenant_id, is_active) WHERE is_active = true;

-- 2. Staging metadata for uploaded company cost spreadsheets, CSV price lists, & payroll sheets
CREATE TABLE IF NOT EXISTS public.tenant_cost_documents (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    document_type       VARCHAR(32) NOT NULL CHECK (document_type IN (
        'supplier_pricelist', 'supplier_invoice', 'payroll_sheet', 'fleet_ledger', 'past_quote'
    )),
    supplier_hint       TEXT NOT NULL DEFAULT '',
    file_name           TEXT NOT NULL,
    file_path           TEXT NOT NULL,
    mime_type           TEXT NOT NULL,
    file_size_bytes     BIGINT NOT NULL CHECK (file_size_bytes >= 0),
    content_hash        TEXT NOT NULL,
    parse_status        VARCHAR(32) NOT NULL DEFAULT 'parsed_pending_review' CHECK (parse_status IN (
        'uploaded', 'parsed_pending_review', 'approved', 'rejected', 'failed'
    )),
    parser_used         TEXT NOT NULL DEFAULT 'csv_deterministic',
    warnings_json       JSONB NOT NULL DEFAULT '[]'::jsonb,
    row_count           INTEGER NOT NULL DEFAULT 0,
    uploaded_by         UUID REFERENCES public.users(id) ON DELETE SET NULL,
    approved_by         UUID REFERENCES public.users(id) ON DELETE SET NULL,
    approved_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tenant_cost_documents_tenant
    ON public.tenant_cost_documents (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.cost_ingestion_rows (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    document_id         UUID NOT NULL REFERENCES public.tenant_cost_documents(id) ON DELETE CASCADE,
    row_index           INTEGER NOT NULL,
    raw_row_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
    normalized_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
    target_table        VARCHAR(40) NOT NULL CHECK (target_table IN (
        'supplier_materials', 'labor_roles', 'fleet_cost_profiles', 'subcontractor_rates'
    )),
    confidence          NUMERIC(4,3) NOT NULL DEFAULT 1.000,
    validation_errors   JSONB NOT NULL DEFAULT '[]'::jsonb,
    price_delta_pct     NUMERIC(8,4),
    review_status       VARCHAR(24) NOT NULL DEFAULT 'auto_valid' CHECK (review_status IN (
        'auto_valid', 'needs_review', 'approved', 'rejected'
    )),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cost_ingestion_rows_doc
    ON public.cost_ingestion_rows (document_id, row_index);

-- 3. Net supplier material costs (wholesaler rabatfiler / SKU ledger)
CREATE TABLE IF NOT EXISTS public.supplier_materials (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    source_document_id      UUID REFERENCES public.tenant_cost_documents(id) ON DELETE SET NULL,
    supplier_name           TEXT NOT NULL,
    supplier_sku            TEXT NOT NULL,
    canonical_category      TEXT NOT NULL,
    name                    TEXT NOT NULL,
    base_unit               TEXT NOT NULL CHECK (base_unit IN ('stk', 'm', 'm2', 'm3', 'kg', 'liter', 'pack')),
    pack_quantity           NUMERIC(12,4) NOT NULL DEFAULT 1 CHECK (pack_quantity > 0),
    list_price_ex_vat_dkk   NUMERIC(14,4) NOT NULL CHECK (list_price_ex_vat_dkk >= 0),
    discount_pct            NUMERIC(5,4) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct < 1),
    net_unit_cost_dkk       NUMERIC(14,4) GENERATED ALWAYS AS ((list_price_ex_vat_dkk * (1 - discount_pct)) / pack_quantity) STORED,
    default_waste_pct       NUMERIC(5,4) CHECK (default_waste_pct IS NULL OR (default_waste_pct >= 0 AND default_waste_pct <= 0.5)),
    effective_from          DATE NOT NULL DEFAULT CURRENT_DATE,
    is_active               BOOLEAN NOT NULL DEFAULT true,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, supplier_name, supplier_sku, effective_from)
);
CREATE INDEX IF NOT EXISTS idx_supplier_materials_lookup
    ON public.supplier_materials (tenant_id, canonical_category, is_active);

-- 4. Loaded Danish labor roles (base wage + feriepenge + fritvalg + pension + social / utilization)
CREATE TABLE IF NOT EXISTS public.labor_roles (
    id                                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    source_document_id                      UUID REFERENCES public.tenant_cost_documents(id) ON DELETE SET NULL,
    role_code                               TEXT NOT NULL,
    role_name                               TEXT NOT NULL,
    base_hourly_wage_dkk                    NUMERIC(10,2) NOT NULL CHECK (base_hourly_wage_dkk > 0),
    feriepenge_pct                          NUMERIC(5,4) NOT NULL DEFAULT 0.1250 CHECK (feriepenge_pct >= 0 AND feriepenge_pct <= 0.5),
    sh_fritvalg_pct                         NUMERIC(5,4) NOT NULL DEFAULT 0.0900 CHECK (sh_fritvalg_pct >= 0 AND sh_fritvalg_pct <= 0.5),
    employer_pension_pct                    NUMERIC(5,4) NOT NULL DEFAULT 0.1100 CHECK (employer_pension_pct >= 0 AND employer_pension_pct <= 0.5),
    social_atp_aubi_dkk_per_hour            NUMERIC(10,2) NOT NULL DEFAULT 24.00 CHECK (social_atp_aubi_dkk_per_hour >= 0),
    utilization_rate                        NUMERIC(5,4) NOT NULL DEFAULT 0.7800 CHECK (utilization_rate > 0.20 AND utilization_rate <= 1.0),
    loaded_cost_per_paid_hour_dkk           NUMERIC(12,4) GENERATED ALWAYS AS (
        base_hourly_wage_dkk * (1 + feriepenge_pct + sh_fritvalg_pct + employer_pension_pct) + social_atp_aubi_dkk_per_hour
    ) STORED,
    effective_billable_cost_per_hour_dkk    NUMERIC(12,4) GENERATED ALWAYS AS (
        (base_hourly_wage_dkk * (1 + feriepenge_pct + sh_fritvalg_pct + employer_pension_pct) + social_atp_aubi_dkk_per_hour) / utilization_rate
    ) STORED,
    overtime_multiplier                     NUMERIC(4,2) NOT NULL DEFAULT 1.50 CHECK (overtime_multiplier >= 1.0),
    is_active                               BOOLEAN NOT NULL DEFAULT true,
    created_at                              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, role_code)
);

-- 5. Service van & fleet unit economics
CREATE TABLE IF NOT EXISTS public.fleet_cost_profiles (
    id                                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    source_document_id                      UUID REFERENCES public.tenant_cost_documents(id) ON DELETE SET NULL,
    vehicle_class                           TEXT NOT NULL,
    label                                   TEXT NOT NULL,
    monthly_lease_dkk                       NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (monthly_lease_dkk >= 0),
    monthly_insurance_tax_maintenance_dkk   NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (monthly_insurance_tax_maintenance_dkk >= 0),
    assumed_billable_jobs_per_month         NUMERIC(8,2) NOT NULL DEFAULT 35 CHECK (assumed_billable_jobs_per_month > 0),
    fuel_or_kwh_dkk_per_km                  NUMERIC(8,4) NOT NULL DEFAULT 2.20 CHECK (fuel_or_kwh_dkk_per_km >= 0),
    wear_tires_dkk_per_km                   NUMERIC(8,4) NOT NULL DEFAULT 2.60 CHECK (wear_tires_dkk_per_km >= 0),
    parking_toll_default_dkk                NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (parking_toll_default_dkk >= 0),
    fixed_dispatch_fee_dkk                  NUMERIC(10,2) GENERATED ALWAYS AS (
        (monthly_lease_dkk + monthly_insurance_tax_maintenance_dkk) / assumed_billable_jobs_per_month
    ) STORED,
    variable_dkk_per_km                     NUMERIC(8,4) GENERATED ALWAYS AS (
        fuel_or_kwh_dkk_per_km + wear_tires_dkk_per_km
    ) STORED,
    is_active                               BOOLEAN NOT NULL DEFAULT true,
    created_at                              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, vehicle_class)
);

-- 6. Subcontractor & fixed site service rates (scaffolding, skips, asbestos, specialized trades)
CREATE TABLE IF NOT EXISTS public.subcontractor_rates (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    source_document_id      UUID REFERENCES public.tenant_cost_documents(id) ON DELETE SET NULL,
    rate_code               TEXT NOT NULL,
    label                   TEXT NOT NULL,
    unit                    TEXT NOT NULL CHECK (unit IN ('fixed', 'hour', 'm2', 'lm', 'ton', 'skip')),
    unit_cost_ex_vat_dkk    NUMERIC(12,2) NOT NULL CHECK (unit_cost_ex_vat_dkk >= 0),
    markup_pct_override     NUMERIC(5,4) CHECK (markup_pct_override IS NULL OR (markup_pct_override >= 0 AND markup_pct_override <= 1.0)),
    is_active               BOOLEAN NOT NULL DEFAULT true,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, rate_code)
);

-- 7. Parametric trade job templates bridging catalog_item_id -> BOM, labor, fleet, time & risks
CREATE TABLE IF NOT EXISTS public.trade_job_templates (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    catalog_item_id                 TEXT NOT NULL,
    name                            TEXT NOT NULL,
    trade_type                      TEXT NOT NULL,
    pricing_unit                    TEXT NOT NULL CHECK (pricing_unit IN ('fixed', 'm2', 'lm', 'hour', 'point', 'callout')),
    vat_mode                        TEXT NOT NULL DEFAULT 'inc_vat' CHECK (vat_mode IN ('ex_vat', 'inc_vat')),
    default_scope_value             NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (default_scope_value > 0),
    min_scope_value                 NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (min_scope_value > 0),
    max_scope_value                 NUMERIC(10,2) NOT NULL DEFAULT 2500 CHECK (max_scope_value >= min_scope_value),
    bom_material_rules              JSONB NOT NULL DEFAULT '[]'::jsonb,
    labor_rules                     JSONB NOT NULL DEFAULT '[]'::jsonb,
    fleet_rules                     JSONB NOT NULL DEFAULT '{}'::jsonb,
    subcontractor_rules             JSONB NOT NULL DEFAULT '[]'::jsonb,
    curing_days_base                INTEGER NOT NULL DEFAULT 0 CHECK (curing_days_base >= 0),
    lead_time_days_base             INTEGER NOT NULL DEFAULT 0 CHECK (lead_time_days_base >= 0),
    inclusions_da                   TEXT NOT NULL DEFAULT '',
    exclusions_da                   TEXT NOT NULL DEFAULT '',
    risk_adders                     JSONB NOT NULL DEFAULT '[]'::jsonb,
    emergency_supported             BOOLEAN NOT NULL DEFAULT false,
    min_charge_ex_vat_dkk           NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (min_charge_ex_vat_dkk >= 0),
    target_gross_margin_override    NUMERIC(5,4) CHECK (target_gross_margin_override IS NULL OR (target_gross_margin_override >= 0 AND target_gross_margin_override < 0.90)),
    is_active                       BOOLEAN NOT NULL DEFAULT true,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, catalog_item_id)
);

-- 8. Immutable calculation snapshot linked to project_estimates
CREATE TABLE IF NOT EXISTS public.quote_calculations (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    estimate_id                     UUID NOT NULL REFERENCES public.project_estimates(id) ON DELETE CASCADE,
    template_id                     UUID REFERENCES public.trade_job_templates(id) ON DELETE SET NULL,
    engine_version                  TEXT NOT NULL DEFAULT 'unit-econ-v1',
    economic_profile_snapshot       JSONB NOT NULL DEFAULT '{}'::jsonb,
    inputs_json                     JSONB NOT NULL DEFAULT '{}'::jsonb,
    line_items_json                 JSONB NOT NULL DEFAULT '[]'::jsonb,
    cost_materials_dkk              NUMERIC(14,2) NOT NULL DEFAULT 0,
    cost_labor_dkk                  NUMERIC(14,2) NOT NULL DEFAULT 0,
    cost_fleet_dkk                  NUMERIC(14,2) NOT NULL DEFAULT 0,
    cost_subcontractor_dkk          NUMERIC(14,2) NOT NULL DEFAULT 0,
    total_cogs_dkk                  NUMERIC(14,2) NOT NULL DEFAULT 0,
    target_gross_margin             NUMERIC(5,4) NOT NULL DEFAULT 0.32,
    projected_gross_profit_dkk      NUMERIC(14,2) NOT NULL DEFAULT 0,
    quoted_ex_vat_min_dkk           NUMERIC(14,2) NOT NULL DEFAULT 0,
    quoted_ex_vat_max_dkk           NUMERIC(14,2) NOT NULL DEFAULT 0,
    quoted_inc_vat_min_dkk          NUMERIC(14,2) NOT NULL DEFAULT 0,
    quoted_inc_vat_max_dkk          NUMERIC(14,2) NOT NULL DEFAULT 0,
    contingency_inc_vat_min_dkk     NUMERIC(14,2) NOT NULL DEFAULT 0,
    contingency_inc_vat_max_dkk     NUMERIC(14,2) NOT NULL DEFAULT 0,
    estimated_hours_min             NUMERIC(8,2) NOT NULL DEFAULT 0,
    estimated_hours_max             NUMERIC(8,2) NOT NULL DEFAULT 0,
    calendar_days_min               INTEGER NOT NULL DEFAULT 0,
    calendar_days_max               INTEGER NOT NULL DEFAULT 0,
    risk_factors_json               JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_quote_calculations_estimate
    ON public.quote_calculations (estimate_id);

-- 9. Additive columns on project_estimates & contact_media (video inspection + duration/risks)
ALTER TABLE public.project_estimates
    ADD COLUMN IF NOT EXISTS calculation_id UUID REFERENCES public.quote_calculations(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS estimated_hours_min NUMERIC(8,2),
    ADD COLUMN IF NOT EXISTS estimated_hours_max NUMERIC(8,2),
    ADD COLUMN IF NOT EXISTS calendar_days_min INTEGER,
    ADD COLUMN IF NOT EXISTS calendar_days_max INTEGER,
    ADD COLUMN IF NOT EXISTS contingency_min_dkk NUMERIC(14,2),
    ADD COLUMN IF NOT EXISTS contingency_max_dkk NUMERIC(14,2),
    ADD COLUMN IF NOT EXISTS risk_factors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS vat_included BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS unit_breakdown_json JSONB;

ALTER TABLE public.contact_media
    ADD COLUMN IF NOT EXISTS media_kind VARCHAR(16) NOT NULL DEFAULT 'image',
    ADD COLUMN IF NOT EXISTS ai_inspection_json JSONB,
    ADD COLUMN IF NOT EXISTS ai_model TEXT,
    ADD COLUMN IF NOT EXISTS ai_analyzed_at TIMESTAMPTZ;

-- 10. Enable RLS, tenant immutability triggers, and omni_app grants
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'tenant_economic_profiles',
        'tenant_cost_documents',
        'cost_ingestion_rows',
        'supplier_materials',
        'labor_roles',
        'fleet_cost_profiles',
        'subcontractor_rates',
        'trade_job_templates',
        'quote_calculations'
    ]
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP TRIGGER IF EXISTS %I_tenant_immutable ON public.%I', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER %I_tenant_immutable BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION prevent_tenant_reassignment()',
            tbl, tbl
        );
        EXECUTE format('DROP POLICY IF EXISTS %I_read ON public.%I', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_read ON public.%I FOR SELECT TO omni_app USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active) AND (public.is_agency() OR public.is_tenant_member(tenant_id)))',
            tbl, tbl
        );

        IF tbl <> 'quote_calculations' THEN
            EXECUTE format('DROP POLICY IF EXISTS %I_write ON public.%I', tbl, tbl);
            EXECUTE format(
                'CREATE POLICY %I_write ON public.%I FOR ALL TO omni_app USING (EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active) AND (public.is_agency() OR public.is_tenant_owner(tenant_id))) WITH CHECK (EXISTS (SELECT 1 FROM public.users u WHERE u.id = public.app_user_id() AND u.is_active) AND (public.is_agency() OR public.is_tenant_owner(tenant_id)))',
                tbl, tbl
            );
            EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO omni_app', tbl);
        ELSE
            EXECUTE format('GRANT SELECT ON public.%I TO omni_app', tbl);
        END IF;
    END LOOP;
END $$;

-- 11. Calibrated Enterprise Seed for Client #1: Dansk Byg & Renovering ApS (Storkøbenhavn 2025-2026)
INSERT INTO public.tenant_economic_profiles (
    tenant_id, version, is_active, vat_rate, default_target_gross_margin,
    default_material_markup_pct, default_waste_factor_pct, default_subcontractor_markup_pct,
    overhead_allocation_pct, default_contingency_pct, uncertainty_band_pct,
    billable_hours_per_day, emergency_overtime_multiplier
)
VALUES (
    '11111111-1111-4111-8111-111111111111', 1, true, 0.2500, 0.3000,
    0.1500, 0.0800, 0.1200,
    0.0500, 0.1500, 0.1000,
    6.50, 2.00
)
ON CONFLICT (tenant_id, version) DO NOTHING;

INSERT INTO public.labor_roles (
    tenant_id, role_code, role_name, base_hourly_wage_dkk,
    feriepenge_pct, sh_fritvalg_pct, employer_pension_pct,
    social_atp_aubi_dkk_per_hour, utilization_rate, overtime_multiplier
)
VALUES
    ('11111111-1111-4111-8111-111111111111', 'tomrer_svend', 'Tømrer & Bygningssnedker Svend', 260.00, 0.1250, 0.0900, 0.1100, 24.00, 0.7800, 1.50),
    ('11111111-1111-4111-8111-111111111111', 'murer_svend', 'Murer & Fliselægger Svend', 270.00, 0.1250, 0.0900, 0.1100, 24.00, 0.7800, 1.50),
    ('11111111-1111-4111-8111-111111111111', 'vvs_autoriseret', 'Autoriseret VVS-Installatør', 300.00, 0.1250, 0.0900, 0.1100, 26.00, 0.7600, 1.75),
    ('11111111-1111-4111-8111-111111111111', 'el_autoriseret', 'Autoriseret Elektriker', 295.00, 0.1250, 0.0900, 0.1100, 26.00, 0.7600, 1.75)
ON CONFLICT (tenant_id, role_code) DO NOTHING;

INSERT INTO public.fleet_cost_profiles (
    tenant_id, vehicle_class, label, monthly_lease_dkk,
    monthly_insurance_tax_maintenance_dkk, assumed_billable_jobs_per_month,
    fuel_or_kwh_dkk_per_km, wear_tires_dkk_per_km, parking_toll_default_dkk
)
VALUES (
    '11111111-1111-4111-8111-111111111111', 'servicevogn_standard',
    'Servicevogn 3,5t (Værktøj & Materialebil)', 4800.00, 2200.00, 35.00, 2.20, 2.60, 0.00
)
ON CONFLICT (tenant_id, vehicle_class) DO NOTHING;

INSERT INTO public.supplier_materials (
    tenant_id, supplier_name, supplier_sku, canonical_category, name,
    base_unit, pack_quantity, list_price_ex_vat_dkk, discount_pct, default_waste_pct
)
VALUES
    ('11111111-1111-4111-8111-111111111111', 'Stark', 'STK-BAD-MEM', 'bath_membrane', 'Vådrumssikring, Primer & Tætningsbånd (BR18)', 'm2', 1.0000, 420.00, 0.1800, 0.0800),
    ('11111111-1111-4111-8111-111111111111', 'Stark', 'STK-BAD-FLS', 'bath_tiles', 'Standard Klinker, Fliseklæb & Fugepakke', 'm2', 1.0000, 960.00, 0.1500, 0.1000),
    ('11111111-1111-4111-8111-111111111111', 'Brødrene Dahl', 'BD-BAD-VVS', 'bath_sanitary_vvs', 'VVS Basispakke (Væghængt toilet, afløb, PEX & armaturer)', 'stk', 1.0000, 22500.00, 0.2200, 0.0500),
    ('11111111-1111-4111-8111-111111111111', 'Lemvigh-Müller', 'LM-BAD-EL', 'bath_el_floorheat', 'El & El-gulvvarme / Spots Basispakke', 'stk', 1.0000, 11200.00, 0.2000, 0.0500),
    ('11111111-1111-4111-8111-111111111111', 'AO', 'AO-KK-KIT', 'kitchen_install_mat', 'Køkken Tilslutningspakke (Fittings, flexslanger, fugemasse)', 'stk', 1.0000, 3800.00, 0.1500, 0.0500),
    ('11111111-1111-4111-8111-111111111111', 'Stark', 'STK-TIL-RA', 'extension_shell', 'Tilbygning Råhus, Fundament, Isolering, Vinduer & Tag', 'm2', 1.0000, 9600.00, 0.1500, 0.0800),
    ('11111111-1111-4111-8111-111111111111', 'Stark', 'STK-TAG-PK', 'roof_tile_pack', 'Tegl/Betontagsten, Undertag, Lægter & Skruer', 'm2', 1.0000, 620.00, 0.1800, 0.1000),
    ('11111111-1111-4111-8111-111111111111', 'Stark', 'STK-REN-PK', 'renovation_interior', 'Indvendig Renoveringspakke (Gips, gulv, maling, lister)', 'm2', 1.0000, 4400.00, 0.1500, 0.0800),
    ('11111111-1111-4111-8111-111111111111', 'Stark', 'STK-AKUT-KIT', 'emergency_seal_kit', 'Akut Afdækning & Tætningspakke (Presenning, lægter, fittings)', 'stk', 1.0000, 1450.00, 0.1000, 0.0500)
ON CONFLICT (tenant_id, supplier_name, supplier_sku, effective_from) DO NOTHING;

INSERT INTO public.subcontractor_rates (
    tenant_id, rate_code, label, unit, unit_cost_ex_vat_dkk
)
VALUES
    ('11111111-1111-4111-8111-111111111111', 'stillads_tag', 'Facadestillads & sikkerhedsrækværk', 'fixed', 14500.00),
    ('11111111-1111-4111-8111-111111111111', 'affald_container', 'Container & sortering af byggeaffald', 'fixed', 3800.00),
    ('11111111-1111-4111-8111-111111111111', 'asbest_sanering', 'Autoriseret asbest- eller miljøsanering', 'fixed', 18500.00),
    ('11111111-1111-4111-8111-111111111111', 'faldstamme_omlaeg', 'Flytning af toilet/afløb eller faldstamme-arbejde', 'fixed', 16500.00),
    ('11111111-1111-4111-8111-111111111111', 'arkitekt_ing', 'Tegninger, statik & byggetilladelse', 'fixed', 22000.00)
ON CONFLICT (tenant_id, rate_code) DO NOTHING;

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
        'proj-bath',
        'Komplet Nyt Badeværelse (inkl. vådrumssikring, VVS & El)',
        'bathroom',
        'm2',
        'inc_vat',
        6.00, 2.50, 45.00,
        '[
          {"canonical_category": "bath_sanitary_vvs", "qty_base": 1, "qty_per_unit": 0},
          {"canonical_category": "bath_el_floorheat", "qty_base": 1, "qty_per_unit": 0},
          {"canonical_category": "bath_membrane", "qty_base": 8, "qty_per_unit": 3.5},
          {"canonical_category": "bath_tiles", "qty_base": 4, "qty_per_unit": 3.2}
        ]'::jsonb,
        '[
          {"role_code": "murer_svend", "hours_base": 24, "hours_per_unit": 5.5, "crew_size": 1},
          {"role_code": "vvs_autoriseret", "hours_base": 20, "hours_per_unit": 1.2, "crew_size": 1},
          {"role_code": "el_autoriseret", "hours_base": 14, "hours_per_unit": 0.8, "crew_size": 1},
          {"role_code": "tomrer_svend", "hours_base": 12, "hours_per_unit": 1.5, "crew_size": 1}
        ]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 12, "trips_per_unit": 1, "default_roundtrip_km": 30}'::jsonb,
        '[{"rate_code": "affald_container", "qty_base": 1, "qty_per_unit": 0}]'::jsonb,
        10, 5,
        'Nedrivning, bortskaffelse, støbning, BR18 vådrumssikring, fliselægning, standard VVS & el-tilslutning.',
        'Luksus specialfliser (>600 kr./m²), flytning af faldstamme og uforudsete fugt-/rådskader bag vægge.',
        '[
          {"key": "hidden_moisture_rot", "label_da": "Skjult fugt, råd eller skimmelsvamp bag fliser/undergulv", "min_ex_vat_dkk": 18000, "max_ex_vat_dkk": 36000, "extra_days": 5},
          {"key": "relocate_plumbing", "label_da": "Flytning af afløb/toilet eller tærede faldstammer i ældre bolig", "min_ex_vat_dkk": 16000, "max_ex_vat_dkk": 32000, "extra_days": 4},
          {"key": "legacy_wiring", "label_da": "Opgradering af ældre/ulovlig el-tavle eller skjult føring", "min_ex_vat_dkk": 9000, "max_ex_vat_dkk": 20000, "extra_days": 2}
        ]'::jsonb,
        false, 125000.00, 0.3000
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'proj-kitchen',
        'Køkkenmontering & Tilpasning (ekskl. køkkenelementer)',
        'kitchen',
        'fixed',
        'inc_vat',
        1.00, 1.00, 1.00,
        '[{"canonical_category": "kitchen_install_mat", "qty_base": 1, "qty_per_unit": 0}]'::jsonb,
        '[
          {"role_code": "tomrer_svend", "hours_base": 24, "hours_per_unit": 0, "crew_size": 1},
          {"role_code": "vvs_autoriseret", "hours_base": 5, "hours_per_unit": 0, "crew_size": 1},
          {"role_code": "el_autoriseret", "hours_base": 5, "hours_per_unit": 0, "crew_size": 1}
        ]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 4, "trips_per_unit": 0, "default_roundtrip_km": 30}'::jsonb,
        '[{"rate_code": "affald_container", "qty_base": 0.6, "qty_per_unit": 0}]'::jsonb,
        1, 3,
        'Nedtagning af eksisterende køkken, montering af skabe/bordplade samt autoriseret VVS og El-tilslutning.',
        'Selve køkkenelementerne og hvidevarer; specialfremstillet stenbordplade har typisk 2-3 ugers leveringstid.',
        '[
          {"key": "move_installations", "label_da": "Flytning af vand, afløb eller 400V kraftgruppe til kogeø", "min_ex_vat_dkk": 6500, "max_ex_vat_dkk": 15000, "extra_days": 2},
          {"key": "uneven_subfloor", "label_da": "Opretning af skæve vægge/undergulv eller skjult fugt ved vask", "min_ex_vat_dkk": 5000, "max_ex_vat_dkk": 12000, "extra_days": 2}
        ]'::jsonb,
        false, 18000.00, 0.3000
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'proj-extension',
        'Tilbygning / Helårs-udestue (BR18 nøglefærdig)',
        'extension',
        'm2',
        'inc_vat',
        25.00, 8.00, 200.00,
        '[{"canonical_category": "extension_shell", "qty_base": 4, "qty_per_unit": 0.72}]'::jsonb,
        '[
          {"role_code": "tomrer_svend", "hours_base": 32, "hours_per_unit": 5.2, "crew_size": 2},
          {"role_code": "murer_svend", "hours_base": 24, "hours_per_unit": 2.4, "crew_size": 1},
          {"role_code": "el_autoriseret", "hours_base": 16, "hours_per_unit": 0.9, "crew_size": 1},
          {"role_code": "vvs_autoriseret", "hours_base": 12, "hours_per_unit": 0.6, "crew_size": 1}
        ]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 14, "trips_per_unit": 0.4, "default_roundtrip_km": 32}'::jsonb,
        '[{"rate_code": "affald_container", "qty_base": 1.5, "qty_per_unit": 0.04}]'::jsonb,
        18, 25,
        'Fundament, råhus, isolering efter BR18, tag/facade, standard vinduer, gulvvarme og el.',
        'Arkitekt, statiske beregninger, geoteknik/pilotering samt kommunal byggesagsbehandling (typisk 4-12 uger).',
        '[
          {"key": "poor_soil_piling", "label_da": "Blød bund / behov for ekstra fundering eller pilotering", "min_ex_vat_dkk": 38000, "max_ex_vat_dkk": 85000, "extra_days": 10},
          {"key": "add_wetroom", "label_da": "Inkludering af ekstra vådrum/badeværelse i tilbygning", "min_ex_vat_dkk": 95000, "max_ex_vat_dkk": 180000, "extra_days": 15}
        ]'::jsonb,
        false, 195000.00, 0.2800
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'proj-roof',
        'Nyt Tag (Tegl/Betontagsten inkl. undertag, stillads & bortskaffelse)',
        'roof',
        'm2',
        'inc_vat',
        120.00, 25.00, 800.00,
        '[{"canonical_category": "roof_tile_pack", "qty_base": 0, "qty_per_unit": 1.0}]'::jsonb,
        '[
          {"role_code": "tomrer_svend", "hours_base": 12, "hours_per_unit": 0.52, "crew_size": 2}
        ]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 8, "trips_per_unit": 0.04, "default_roundtrip_km": 30}'::jsonb,
        '[
          {"rate_code": "stillads_tag", "qty_base": 1, "qty_per_unit": 0},
          {"rate_code": "affald_container", "qty_base": 1, "qty_per_unit": 0.01}
        ]'::jsonb,
        0, 7,
        'Nedrivning og bortskaffelse af gammelt tag, sikkerhedsstillads, fast undertag, lægter og nye tagsten.',
        'Miljø-/asbestsanering ved gamle eternittage, nye ovenlysvinduer og udskiftning af rådne spær.',
        '[
          {"key": "asbestos_abatement", "label_da": "Autoriseret sanering af asbestholdigt eternittag", "min_ex_vat_dkk": 18500, "max_ex_vat_dkk": 42000, "extra_days": 4},
          {"key": "damaged_rafters", "label_da": "Udskiftning af rådne spær eller tagfod efter afdækning", "min_ex_vat_dkk": 15000, "max_ex_vat_dkk": 38000, "extra_days": 3}
        ]'::jsonb,
        false, 65000.00, 0.3000
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'trade-01',
        'Tømrer & Bygningssnedker Timearbejde (inkl. servicevogn)',
        'carpentry_hourly',
        'hour',
        'inc_vat',
        4.00, 1.00, 250.00,
        '[]'::jsonb,
        '[{"role_code": "tomrer_svend", "hours_base": 0, "hours_per_unit": 1.0, "crew_size": 1}]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 1, "trips_per_unit": 0.125, "default_roundtrip_km": 28}'::jsonb,
        '[]'::jsonb,
        0, 1,
        'Faglært tømrersvend og fuldt udstyret servicevogn.',
        'Materialer afregnes efter forbrug; parkeringsafgifter i indre by tillægges.',
        '[
          {"key": "hidden_structural", "label_da": "Skjult råd i konstruktion eller ekstra materialeforbrug", "min_ex_vat_dkk": 1500, "max_ex_vat_dkk": 6500, "extra_days": 1}
        ]'::jsonb,
        false, 850.00, 0.3000
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'trade-02',
        'Murer & Flisearbejde Timearbejde (inkl. servicevogn)',
        'masonry_hourly',
        'hour',
        'inc_vat',
        4.00, 1.00, 250.00,
        '[]'::jsonb,
        '[{"role_code": "murer_svend", "hours_base": 0, "hours_per_unit": 1.0, "crew_size": 1}]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 1, "trips_per_unit": 0.125, "default_roundtrip_km": 28}'::jsonb,
        '[]'::jsonb,
        1, 1,
        'Faglært murer/fliselægger og servicevogn.',
        'Fliser, mørtel, vådrumsmembran og større stillads afregnes særskilt.',
        '[
          {"key": "subfloor_prep", "label_da": "Ekstra selvnivellering eller opretning af gammelt underlag", "min_ex_vat_dkk": 1800, "max_ex_vat_dkk": 7500, "extra_days": 1}
        ]'::jsonb,
        false, 900.00, 0.3000
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'callout-urgent',
        'Akut Udrykning (Vandskade / Tagskade / Storm — inkl. 2 timers nødindsats)',
        'emergency',
        'callout',
        'inc_vat',
        1.00, 1.00, 1.00,
        '[{"canonical_category": "emergency_seal_kit", "qty_base": 1, "qty_per_unit": 0}]'::jsonb,
        '[{"role_code": "tomrer_svend", "hours_base": 2.0, "hours_per_unit": 0, "crew_size": 1, "overtime": true}]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 1, "trips_per_unit": 0, "default_roundtrip_km": 40}'::jsonb,
        '[]'::jsonb,
        0, 0,
        'Akut udrykningsgebyr, servicevogn, første 2,5 timers skadesikring samt midlertidig afdækning/tætning.',
        'Endelig udbedring og følgeskader (affugtning, spær, VVS-udskiftning) prissættes efter skadesgennemgang.',
        '[
          {"key": "severe_structural_emergency", "label_da": "Omfattende vand-/stormskade med behov for kran, VVS eller affugtere", "min_ex_vat_dkk": 4500, "max_ex_vat_dkk": 18000, "extra_days": 3}
        ]'::jsonb,
        true, 3400.00, 0.3200
    ),
    (
        '11111111-1111-4111-8111-111111111111',
        'proj-renovation',
        'Indvendig Totalrenovering (gulve, vægge, lofter, el)',
        'renovation',
        'm2',
        'inc_vat',
        75.00, 15.00, 500.00,
        '[{"canonical_category": "renovation_interior", "qty_base": 0, "qty_per_unit": 1.0}]'::jsonb,
        '[
          {"role_code": "tomrer_svend", "hours_base": 24, "hours_per_unit": 2.8, "crew_size": 2},
          {"role_code": "el_autoriseret", "hours_base": 14, "hours_per_unit": 1.0, "crew_size": 1}
        ]'::jsonb,
        '{"vehicle_class": "servicevogn_standard", "trips_base": 14, "trips_per_unit": 0.25, "default_roundtrip_km": 30}'::jsonb,
        '[{"rate_code": "affald_container", "qty_base": 1, "qty_per_unit": 0.02}]'::jsonb,
        4, 7,
        'Nedrivning, nye lofter/gips, gulve, fodpaneler, maling og opdaterede el-udtag.',
        'Bærende væggenomslag (ingeniør/stålbjælke), nyt badeværelse og nyt køkken.',
        '[
          {"key": "load_bearing_beam", "label_da": "Nedrivning af bærende væg inkl. stålbjælke og ingeniør", "min_ex_vat_dkk": 28000, "max_ex_vat_dkk": 55000, "extra_days": 5},
          {"key": "hidden_damp_mold", "label_da": "Skjult fugt eller gamle kabler bag forsatsvægge", "min_ex_vat_dkk": 15000, "max_ex_vat_dkk": 35000, "extra_days": 4}
        ]'::jsonb,
        false, 95000.00, 0.3000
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
    target_gross_margin_override = EXCLUDED.target_gross_margin_override;

-- 12. Upgrade Client #1's pricing_catalog metadata cleanly so fallback & LLM prompts reflect real Storkøbenhavn brackets & hourly/emergency models (including vat_included flag)
UPDATE public.tenants t
   SET pricing_catalog = (
     SELECT jsonb_agg(
       CASE item->>'id'
         WHEN 'trade-01' THEN item || '{"estimate_model":"per_hour","estimate_min_dkk":625,"estimate_max_dkk":700,"vat_included":false}'::jsonb
         WHEN 'trade-02' THEN item || '{"estimate_model":"per_hour","estimate_min_dkk":650,"estimate_max_dkk":725,"vat_included":false}'::jsonb
         WHEN 'proj-bath' THEN item || '{"price_dkk":235000,"unit":"vejledende overslag inkl. moms (typisk 195.000 - 285.000 kr.)","estimate_model":"fixed","estimate_min_dkk":195000,"estimate_max_dkk":285000,"vat_included":true}'::jsonb
         WHEN 'proj-kitchen' THEN item || '{"price_dkk":42000,"unit":"vejledende montering inkl. moms (typisk 28.000 - 58.000 kr. ekskl. elementer)","estimate_model":"fixed","estimate_min_dkk":28000,"estimate_max_dkk":58000,"vat_included":true}'::jsonb
         WHEN 'proj-extension' THEN item || '{"price_dkk":25000,"unit":"kr. pr. kvadratmeter inkl. moms (typisk 21.000 - 31.000 kr./m²)","estimate_model":"per_square_meter","estimate_min_dkk":21000,"estimate_max_dkk":31000,"vat_included":true}'::jsonb
         WHEN 'proj-roof' THEN item || '{"price_dkk":2350,"unit":"kr. pr. kvadratmeter inkl. moms inkl. stillads (typisk 1.900 - 2.800 kr./m²)","estimate_model":"per_square_meter","estimate_min_dkk":1900,"estimate_max_dkk":2800,"vat_included":true}'::jsonb
         WHEN 'callout-urgent' THEN item || '{"price_dkk":4900,"unit":"akut udrykning inkl. moms og 2,5 timers sikring (typisk 4.200 - 6.800 kr.)","estimate_model":"callout","estimate_min_dkk":4200,"estimate_max_dkk":6800,"vat_included":true}'::jsonb
         ELSE item
       END ORDER BY ordinality
     )
     FROM jsonb_array_elements(t.pricing_catalog) WITH ORDINALITY AS entries(item, ordinality)
   )
 WHERE t.id = '11111111-1111-4111-8111-111111111111'
   AND jsonb_typeof(t.pricing_catalog) = 'array';

COMMIT;
