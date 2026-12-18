"""Strict Pydantic v2 data contract for prospect_bundle.json.

All asset paths are stored as POSIX relative paths (e.g. 'gbp_card_da.png',
'photos/photo_01.webp') so Remotion's staticFile() works identically on
Windows 11, macOS, and Linux.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

SlugStr = Annotated[str, Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")]
HexColor = Annotated[str, Field(pattern=r"^#[0-9A-Fa-f]{6}$")]
DanishCVR = Annotated[str, Field(pattern=r"^\d{8}$")]
RelAssetPath = Annotated[str, Field(pattern=r"^[a-zA-Z0-9._/-]+$")]
DayKey = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NormalizedRect(StrictModel):
    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    width: float = Field(gt=0.0, le=1.0)
    height: float = Field(gt=0.0, le=1.0)


class BBox(StrictModel):
    """Exact 2x Retina physical pixel box + resolution-independent 0..1 box."""

    x: int = Field(ge=0)
    y: int = Field(ge=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    viewport_width: int = Field(gt=0)
    viewport_height: int = Field(gt=0)
    dpr: float = Field(gt=0)
    norm: NormalizedRect
    matched_text: Optional[str] = None


class CropBox(StrictModel):
    """Normalized [0..1] face-safe / energy-centered crop window."""

    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    width: float = Field(gt=0.0, le=1.0)
    height: float = Field(gt=0.0, le=1.0)


class Meta(StrictModel):
    schema_version: Literal["2.0"] = "2.0"
    slug: SlugStr
    scraped_at: datetime
    source_mode: Literal["direct_links"] = "direct_links"


class Company(StrictModel):
    name: str = Field(min_length=1)
    domain: Optional[str] = None
    website_url: Optional[str] = None
    website_status: Literal["own_domain", "facebook_only", "directory", "missing", "unreachable"] = "missing"
    ssl_valid: Optional[bool] = None
    city: str = Field(min_length=1)
    trade: str = Field(min_length=1)
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    cvr_if_found: Optional[DanishCVR] = None
    services: list[str] = Field(default_factory=list)
    business_hours: dict[DayKey, Optional[str]] = Field(default_factory=dict)
    knowledge_items: list[str] = Field(default_factory=list)


class Brand(StrictModel):
    accent_hex: HexColor = "#1D4ED8"
    secondary_hex: HexColor = "#111318"
    logo_file: Optional[RelAssetPath] = None
    heading_font: str = "Inter"
    body_font: str = "Inter"
    surface_tone: Literal["editorial-light", "charcoal-dark"] = "editorial-light"


class UnansweredReview(StrictModel):
    author: str
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    relative_date: Optional[str] = None
    excerpt: str = Field(max_length=280)


class GBPLocaleCapture(StrictModel):
    locale: Literal["da", "en"]
    screenshot: RelAssetPath
    hours_bbox: Optional[BBox] = None
    reviews_bbox: Optional[BBox] = None
    unanswered_screenshot: Optional[RelAssetPath] = None
    unanswered_bbox: Optional[BBox] = None
    hours_text: Optional[str] = None
    reviews_text: Optional[str] = None
    maps_limited_view: bool = False


class GBPData(StrictModel):
    url: Optional[str] = None
    rating: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    review_count: Optional[int] = Field(default=None, ge=0)
    unanswered_count: Optional[int] = Field(default=None, ge=0)
    closing_time: Optional[str] = None
    hours_state: Literal["open", "closed", "24h", "missing"] = "missing"
    verified_maps_rank: Optional[int] = Field(default=None, ge=1)
    captures: dict[Literal["da", "en"], GBPLocaleCapture] = Field(default_factory=dict)
    unanswered_samples: list[UnansweredReview] = Field(default_factory=list)


class PhotoAsset(StrictModel):
    source: Literal["website", "gbp"] = "website"
    file: RelAssetPath
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    sharpness: float = Field(ge=0.0)
    has_face: bool = False
    crop_box: CropBox
    muted_swatch: HexColor


class Assets(StrictModel):
    site_hero: Optional[RelAssetPath] = None
    site_contact: Optional[RelAssetPath] = None
    sharpness_scores: dict[RelAssetPath, float] = Field(default_factory=dict)
    photos: list[PhotoAsset] = Field(default_factory=list)


class LoomConfig(StrictModel):
    recommended_angle: int = Field(ge=1, le=10)
    include_maps_rank_line: bool = False
    part1_script_filled: str = Field(min_length=1)


class ProspectBundle(StrictModel):
    meta: Meta
    company: Company
    brand: Brand
    gbp: GBPData
    assets: Assets
    loom_config: LoomConfig

    @model_validator(mode="after")
    def validate_invariants(self) -> "ProspectBundle":
        if self.loom_config.include_maps_rank_line and self.gbp.verified_maps_rank is None:
            raise ValueError("include_maps_rank_line=True requires verified_maps_rank.")
        return self
