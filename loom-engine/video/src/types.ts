import { z } from 'zod';

export const NormalizedRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0).max(1),
  height: z.number().min(0).max(1),
});

export const BBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  norm: NormalizedRectSchema,
  matched_text: z.string().nullable().optional(),
});

export const ProspectBundleSchema = z.object({
  meta: z.object({
    slug: z.string(),
  }),
  company: z.object({
    name: z.string(),
    city: z.string().default('Denmark'),
    trade: z.string().default('Residential Construction'),
    cvr_if_found: z.string().nullable().optional(),
    website_url: z.string().nullable().optional(),
  }),
  brand: z.object({
    accent_hex: z.string().default('#D4A853'),
    logo_file: z.string().nullable().optional(),
    heading_font: z.string().default('Inter'),
    body_font: z.string().default('Inter'),
  }),
  gbp: z.object({
    rating: z.number().nullable().optional(),
    review_count: z.number().nullable().optional(),
    unanswered_count: z.number().nullable().optional(),
    closing_time: z.string().nullable().optional(),
    captures: z
      .record(
        z.object({
          screenshot: z.string(),
          hours_bbox: BBoxSchema.nullable().optional(),
          reviews_bbox: BBoxSchema.nullable().optional(),
          unanswered_screenshot: z.string().nullable().optional(),
          unanswered_bbox: BBoxSchema.nullable().optional(),
        }),
      )
      .optional(),
  }),
  assets: z.object({
    site_hero: z.string().nullable().optional(),
    site_contact: z.string().nullable().optional(),
    photos: z
      .array(
        z.object({
          file: z.string(),
        }),
      )
      .default([]),
  }),
});

export type ProspectBundle = z.infer<typeof ProspectBundleSchema>;

export const WordTimestampSchema = z.object({
  word: z.string(),
  startSec: z.number(),
  endSec: z.number(),
});

export const SectionMarkerSchema = z.object({
  id: z.enum([
    's01_google_visibility',
    's02_missed_calls',
    's03_site_visits',
    's04_quoting',
    's05_gbp_profile',
    's06_keep_simple',
    's07_try_yourself',
  ]),
  startSec: z.number(),
  endSec: z.number(),
  beats: z.record(z.number()).default({}),
});

export const TimelineAlignmentSchema = z.object({
  durationSec: z.number(),
  sections: z.array(SectionMarkerSchema),
  words: z.array(WordTimestampSchema).default([]),
});

export type TimelineAlignment = z.infer<typeof TimelineAlignmentSchema>;

export const MasterVideoPropsSchema = z.object({
  themeName: z.enum(['dark_architectural', 'warm_scandinavian']).default('dark_architectural'),
  masterVideoFile: z.string().default('video/Scalix_Elite_Master_Edited.mp4'),
  ambientBedFile: z.string().default('audio/ambient_bed.wav'),
  ambientVolumeDb: z.number().default(-24),
  enableSfx: z.boolean().default(true),
  showSubtitles: z.boolean().default(false),
  prospectBaseDir: z.string().default('prospect/heide-aps'),
  prospect: ProspectBundleSchema,
  timeline: TimelineAlignmentSchema,
  appScreenshots: z
    .object({
      inbox: z.string().nullable().optional(),
      receptionistToggle: z.string().nullable().optional(),
      draftQuoteVat: z.string().nullable().optional(),
      gbpUpload: z.string().nullable().optional(),
      aiAssistant: z.string().nullable().optional(),
    })
    .default({}),
});

export type MasterVideoProps = z.infer<typeof MasterVideoPropsSchema>;
