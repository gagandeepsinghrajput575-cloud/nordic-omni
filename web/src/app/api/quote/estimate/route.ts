import { NextResponse } from 'next/server';
import { apiSession } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { generateBallparkQuote } from '@/lib/quotes/quote-assistant';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const BallparkQuoteSchema = z.object({
  tenantId: z.string().uuid(),
  contactId: z.string().uuid(),
  catalogItemId: z.string().min(1),
  projectType: z.string().min(1),
  scopeDetails: z.string().default(''),
  squareMeters: z.number().positive().nullable().optional(),
  followupNotes: z.string().optional(),
  photoIds: z.array(z.string().uuid()).optional(),
  roundtripKm: z.number().nonnegative().max(1000).nullable().optional(),
  isEmergency: z.boolean().optional(),
  activeRiskKeys: z.array(z.string()).max(12).optional(),
  address: z.string().trim().max(240).nullable().optional(),
  propertyAgeYear: z.number().int().min(1700).max(2100).nullable().optional(),
  buildingType: z.enum(['apartment', 'villa', 'townhouse', 'commercial', 'unknown']).nullable().optional(),
  workScopeType: z.enum(['cosmetic', 'wetroom_kitchen', 'mep', 'full_renovation']).nullable().optional(),
  includesMep: z.boolean().nullable().optional(),
  municipality: z.string().trim().max(80).nullable().optional(),
  finishTier: z.enum(['budget', 'standard', 'premium']).nullable().optional(),
  materialsSuppliedBy: z.enum(['contractor', 'customer']).nullable().optional(),
  access: z
    .object({
      municipality: z.string().trim().max(80).nullable().optional(),
      parkingZone: z.enum(['red', 'green', 'blue', 'yellow', 'frederiksberg', 'unknown']).nullable().optional(),
      floorNumber: z.number().int().min(0).max(50).nullable().optional(),
      hasElevator: z.boolean().nullable().optional(),
      stairWidthCm: z.number().positive().max(500).nullable().optional(),
      estimatedWasteKg: z.number().nonnegative().max(100000).nullable().optional(),
    })
    .nullable()
    .optional(),
});

export async function POST(request: Request): Promise<Response> {
  const session = await apiSession();
  if (!session) return jsonError('Unauthorized', 401);

  const parsed = BallparkQuoteSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid request', 400);
  }

  const {
    tenantId,
    contactId,
    catalogItemId,
    projectType,
    scopeDetails,
    squareMeters,
    followupNotes,
    photoIds,
    roundtripKm,
    isEmergency,
    activeRiskKeys,
    address,
    propertyAgeYear,
    buildingType,
    workScopeType,
    includesMep,
    municipality,
    finishTier,
    materialsSuppliedBy,
    access,
  } = parsed.data;

  if (!session.isAgency && !session.tenantIds.includes(tenantId)) {
    return jsonError('Forbidden: workspace mismatch', 403);
  }

  const normalizedBuildingType: 'villa' | 'apartment' | 'unknown' | null =
    buildingType === 'apartment'
      ? 'apartment'
      : buildingType === 'villa' || buildingType === 'townhouse'
        ? 'villa'
        : buildingType
          ? 'unknown'
          : null;

  try {
    const result = await generateBallparkQuote({
      tenantId,
      contactId,
      catalogItemId,
      projectType,
      scopeDetails,
      squareMeters,
      followupNotes,
      photoIds,
      roundtripKm,
      isEmergency,
      activeRiskKeys,
      address,
      propertyAgeYear,
      buildingType: normalizedBuildingType,
      workScopeType,
      includesMep,
      municipality,
      finishTier,
      materialsSuppliedBy,
      access,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Kunne ikke beregne overslag';
    return jsonError(message, 422);
  }
}
