-- ───────────────────────────────────────────────────────────────────────────
-- 027: information tags, and per-link arrival direction
--
-- Two gaps against what the studios build in Biganto.
--
-- 1. Every marker had to jump somewhere. `target_scene_id` was NOT NULL, so
--    there was no way to place a tag that simply says something — a material,
--    a dimension, a link to the exposé. A tour could be walked but not
--    annotated. Markers now carry a `kind`: 'navigate' keeps a target scene,
--    'info' carries text instead.
--
-- 2. `target_pitch` / `target_yaw` already existed and the player already
--    honoured them, but nothing ever wrote them, so they were always null and
--    every visitor arrived facing the target scene's default view. They are
--    the per-link override: arriving from the hall should face into the room,
--    which is not the same direction as arriving from the kitchen. No schema
--    change is needed for this — only the write path, which now exists.
--
-- `label` doubles as the info tag's title; it was already there and already
-- rendered on the marker, so a tag needs no extra title column.
--
-- Safe to re-run.
-- ───────────────────────────────────────────────────────────────────────────

-- An info tag has no destination.
ALTER TABLE public.tour_hotspots ALTER COLUMN target_scene_id DROP NOT NULL;

ALTER TABLE public.tour_hotspots
  ADD COLUMN IF NOT EXISTS kind     text NOT NULL DEFAULT 'navigate',
  ADD COLUMN IF NOT EXISTS body     text,
  ADD COLUMN IF NOT EXISTS link_url text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tour_hotspots_kind_check'
  ) THEN
    ALTER TABLE public.tour_hotspots
      ADD CONSTRAINT tour_hotspots_kind_check
      CHECK (kind IN ('navigate', 'info'));
  END IF;
END $$;

-- The two kinds have different shapes, and the database is the only place that
-- can hold the rule for every writer: a link that goes nowhere would render as
-- a dead marker, and a tag with a destination would be two things at once.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tour_hotspots_kind_shape_check'
  ) THEN
    ALTER TABLE public.tour_hotspots
      ADD CONSTRAINT tour_hotspots_kind_shape_check
      CHECK (
        (kind = 'navigate' AND target_scene_id IS NOT NULL)
        OR
        (kind = 'info' AND target_scene_id IS NULL)
      );
  END IF;
END $$;

-- An info tag's title is what a reader sees first; an unlabelled one is a dot
-- with nothing to say.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tour_hotspots_info_label_check'
  ) THEN
    ALTER TABLE public.tour_hotspots
      ADD CONSTRAINT tour_hotspots_info_label_check
      CHECK (kind <> 'info' OR (label IS NOT NULL AND length(btrim(label)) > 0));
  END IF;
END $$;

-- The editor and player both read every marker of a scene in one go.
CREATE INDEX IF NOT EXISTS idx_tour_hotspots_scene ON public.tour_hotspots (scene_id);
