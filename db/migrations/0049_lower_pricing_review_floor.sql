-- 0049_lower_pricing_review_floor.sql
-- Align the pricing-review floor with the current offer: the app now submits the
-- 4,200 DKK standard offer (2,400 DKK receptionist-only floor), so the original
-- 7,500 DKK CHECK rejected every submission. Additive + idempotent.

ALTER TABLE public.showcase_pricing_reviews
  DROP CONSTRAINT IF EXISTS showcase_pricing_reviews_proposed_price_dkk_check;

ALTER TABLE public.showcase_pricing_reviews
  ADD CONSTRAINT showcase_pricing_reviews_proposed_price_dkk_check
  CHECK (proposed_price_dkk >= 2400);
