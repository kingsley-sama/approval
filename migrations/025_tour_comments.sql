-- ============================================================
-- MIGRATION 025 — Comments on virtual tours
--
-- Requirement
-- -----------
-- "The best would be if we could revise the whole tour in one revision ...
-- all 360° panorama points which form the tour are integrated into one
-- revision and we can freely jump to each of the points and turn freely."
--
-- A tour review is the panorama review plus one extra axis. A panorama
-- comment answers "where on this sphere"; a tour comment also has to answer
-- "which point of the tour". So this mirrors `panorama_comments` exactly and
-- adds `scene_id`, which is what makes a comment navigable: open it and the
-- player flies to that scene and looks at that pitch/yaw.
--
-- `hfov` is stored alongside so reopening a comment restores the zoom the
-- reviewer had, not just the direction. Biganto does the same thing — its
-- saved viewpoints carry the full camera, not only a heading.
--
-- Customer comments are locked here exactly as migration 024 locks them for
-- images and panoramas: a client's words are the record of what they asked
-- for. The trigger functions from 024 are reused rather than re-declared.
-- ============================================================

CREATE TABLE IF NOT EXISTS tour_comments (
  id                 text PRIMARY KEY,           -- app-supplied nanoid, as elsewhere
  tour_project_id    uuid NOT NULL REFERENCES tour_projects(id) ON DELETE CASCADE,
  scene_id           uuid REFERENCES tour_scenes(id) ON DELETE CASCADE,
  pin_number         int NOT NULL,
  display_number     int,
  content            text NOT NULL,
  user_name          text NOT NULL,
  pitch              double precision NOT NULL,  -- -90..90
  yaw                double precision NOT NULL,  -- -180..180
  hfov               double precision,           -- zoom when the comment was left
  status             text DEFAULT 'active',      -- 'active' | 'resolved' | 'deleted'
  type               text DEFAULT 'comment',     -- 'comment' | 'reply'
  parent_comment_id  text REFERENCES tour_comments(id) ON DELETE CASCADE,
  author_role        text NOT NULL DEFAULT 'team',
  created_at         timestamptz DEFAULT now(),
  updated_at         timestamptz DEFAULT now()
);

-- A reply hangs off its parent and has no place on the sphere of its own, so
-- scene_id is nullable above and only required for a top-level pin.
ALTER TABLE tour_comments
  DROP CONSTRAINT IF EXISTS tour_comments_pin_needs_scene;
ALTER TABLE tour_comments
  ADD CONSTRAINT tour_comments_pin_needs_scene
  CHECK (type = 'reply' OR scene_id IS NOT NULL);

ALTER TABLE tour_comments
  DROP CONSTRAINT IF EXISTS tour_comments_status_check;
ALTER TABLE tour_comments
  ADD CONSTRAINT tour_comments_status_check
  CHECK (status IN ('active', 'resolved', 'deleted'));

ALTER TABLE tour_comments
  DROP CONSTRAINT IF EXISTS tour_comments_author_role_check;
ALTER TABLE tour_comments
  ADD CONSTRAINT tour_comments_author_role_check
  CHECK (author_role IN ('team', 'customer'));

CREATE INDEX IF NOT EXISTS idx_tour_comments_project ON tour_comments(tour_project_id);
CREATE INDEX IF NOT EXISTS idx_tour_comments_scene   ON tour_comments(scene_id);
CREATE INDEX IF NOT EXISTS idx_tour_comments_parent  ON tour_comments(parent_comment_id);
CREATE INDEX IF NOT EXISTS idx_tour_comments_status  ON tour_comments(status);

COMMENT ON COLUMN tour_comments.scene_id IS 'Which point of the tour the pin sits in; NULL only for replies';
COMMENT ON COLUMN tour_comments.hfov     IS 'Camera zoom when the comment was left, so reopening restores the same view';
COMMENT ON COLUMN tour_comments.status   IS 'Lifecycle state: active | resolved | deleted';

-- ------------------------------------------------------------
-- Customer comments are permanent, as on every other surface.
-- Reuses the functions declared in migration 024.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_customer_tour_comment_delete()
RETURNS TRIGGER AS $$
BEGIN
  -- Mirrors 024: only block when the parent still exists, so cascading
  -- deletes of a whole tour are not turned into errors.
  IF OLD.author_role = 'customer'
     AND EXISTS (SELECT 1 FROM public.tour_projects WHERE id = OLD.tour_project_id)
     AND (OLD.parent_comment_id IS NULL
          OR EXISTS (SELECT 1 FROM public.tour_comments WHERE id = OLD.parent_comment_id))
  THEN
    RAISE EXCEPTION 'Comment % was written by the customer and cannot be deleted', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_customer_tour_comment_update ON public.tour_comments;
CREATE TRIGGER trg_prevent_customer_tour_comment_update
  BEFORE UPDATE ON public.tour_comments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_customer_comment_update();

DROP TRIGGER IF EXISTS trg_prevent_customer_tour_comment_delete ON public.tour_comments;
CREATE TRIGGER trg_prevent_customer_tour_comment_delete
  BEFORE DELETE ON public.tour_comments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_customer_tour_comment_delete();

-- ------------------------------------------------------------
-- Floor plan ("plan" in the request).
--
-- Biganto derives its minimap from the 3D model it holds; a panorama tour has
-- no geometry, so the plan is an uploaded image and each scene records where
-- it sits on that image, in percentages. Placed once per tour by hand.
-- ------------------------------------------------------------
ALTER TABLE tour_projects ADD COLUMN IF NOT EXISTS floor_plan_path text;
ALTER TABLE tour_scenes   ADD COLUMN IF NOT EXISTS plan_x double precision;  -- 0..100
ALTER TABLE tour_scenes   ADD COLUMN IF NOT EXISTS plan_y double precision;  -- 0..100

COMMENT ON COLUMN tour_projects.floor_plan_path IS 'Public URL of the uploaded floor plan image, NULL when the tour has none';
COMMENT ON COLUMN tour_scenes.plan_x IS 'Horizontal position of this point on the floor plan, 0-100% of image width';
COMMENT ON COLUMN tour_scenes.plan_y IS 'Vertical position of this point on the floor plan, 0-100% of image height';
