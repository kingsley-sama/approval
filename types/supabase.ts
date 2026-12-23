export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      markup_comments: {
        Row: {
          comment_screenshot_path: string | null
          snapshot_id: string | null
          anchor_confidence: number | null
          anchor: Json | null
          comment_index: number
          content: string
          created_at: string | null
          drawing_id: string | null
          drawing_data: Json | null
          parent_comment_id: string | null
          id: string
          pin_number: number
          thread_id: string
          type: string
          updated_at: string | null
          user_name: string
          x_position: number
          y_position: number
          status: string | null
          display_number: number | null
        }
        Insert: {
          comment_screenshot_path?: string | null
          snapshot_id?: string | null
          anchor_confidence?: number | null
          anchor?: Json | null
          comment_index: number
          content: string
          created_at?: string | null
          drawing_id?: string | null
          drawing_data?: Json | null
          parent_comment_id?: string | null
          id: string
          pin_number: number
          thread_id: string
          type?: string
          updated_at?: string | null
          user_name: string
          x_position?: number
          y_position?: number
          status?: string | null
          display_number?: number | null
        }
        Update: {
          comment_screenshot_path?: string | null
          snapshot_id?: string | null
          anchor_confidence?: number | null
          anchor?: Json | null
          comment_index?: number
          content?: string
          created_at?: string | null
          drawing_id?: string | null
          drawing_data?: Json | null
          parent_comment_id?: string | null
          id?: string
          pin_number?: number
          thread_id?: string
          type?: string
          updated_at?: string | null
          user_name?: string
          x_position?: number
          y_position?: number
          status?: string | null
          display_number?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "markup_comments_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "markup_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      markup_projects: {
        Row: {
          capture_defaults: Json | null
          created_at: string | null
          extraction_timestamp: string | null
          id: string
          kind: string
          markup_url: string | null
          project_name: string
          raw_payload: Json | null
          scraped_data_id: number | null
          site_url: string | null
          total_screenshots: number | null
          total_threads: number | null
          updated_at: string | null
        }
        Insert: {
          capture_defaults?: Json | null
          created_at?: string | null
          extraction_timestamp?: string | null
          id?: string
          kind?: string
          markup_url?: string | null
          project_name: string
          raw_payload?: Json | null
          scraped_data_id?: number | null
          site_url?: string | null
          total_screenshots?: number | null
          total_threads?: number | null
          updated_at?: string | null
        }
        Update: {
          capture_defaults?: Json | null
          created_at?: string | null
          extraction_timestamp?: string | null
          id?: string
          kind?: string
          markup_url?: string | null
          project_name?: string
          raw_payload?: Json | null
          scraped_data_id?: number | null
          site_url?: string | null
          total_screenshots?: number | null
          total_threads?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "markup_projects_scraped_data_id_fkey"
            columns: ["scraped_data_id"]
            isOneToOne: false
            referencedRelation: "scraped_data"
            referencedColumns: ["id"]
          },
        ]
      }
      markup_threads: {
        Row: {
          current_snapshot_id: string | null
          capture_status: string | null
          capture_version: number | null
          captured_at: string | null
          created_at: string | null
          id: string
          image_filename: string | null
          image_index: number | null
          image_path: string | null
          local_image_path: string | null
          page_title: string | null
          project_id: string
          source_url: string | null
          supersedes_thread_id: string | null
          thread_name: string
          updated_at: string | null
          viewport_label: string | null
          viewport_width: number | null
        }
        Insert: {
          current_snapshot_id?: string | null
          capture_status?: string | null
          capture_version?: number | null
          captured_at?: string | null
          created_at?: string | null
          id?: string
          image_filename?: string | null
          image_index?: number | null
          image_path?: string | null
          local_image_path?: string | null
          page_title?: string | null
          project_id: string
          source_url?: string | null
          supersedes_thread_id?: string | null
          thread_name: string
          updated_at?: string | null
          viewport_label?: string | null
          viewport_width?: number | null
        }
        Update: {
          current_snapshot_id?: string | null
          capture_status?: string | null
          capture_version?: number | null
          captured_at?: string | null
          created_at?: string | null
          id?: string
          image_filename?: string | null
          image_index?: number | null
          image_path?: string | null
          local_image_path?: string | null
          page_title?: string | null
          project_id?: string
          source_url?: string | null
          supersedes_thread_id?: string | null
          thread_name?: string
          updated_at?: string | null
          viewport_label?: string | null
          viewport_width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "markup_threads_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "markup_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      pin: {
        Row: {
          comment_attatchment: string | null
          date_added: string | null
          id: number
          thread_id: number | null
          x_cord: number
          y_cord: number
        }
        Insert: {
          comment_attatchment?: string | null
          date_added?: string | null
          id?: number
          thread_id?: number | null
          x_cord: number
          y_cord: number
        }
        Update: {
          comment_attatchment?: string | null
          date_added?: string | null
          id?: number
          thread_id?: number | null
          x_cord?: number
          y_cord?: number
        }
        Relationships: [
          {
            foreignKeyName: "pin_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          date_created: string | null
          description: string | null
          id: number
          name: string
        }
        Insert: {
          date_created?: string | null
          description?: string | null
          id?: number
          name: string
        }
        Update: {
          date_created?: string | null
          description?: string | null
          id?: number
          name?: string
        }
        Relationships: []
      }
      scraped_data: {
        Row: {
          created_at: string | null
          duration_seconds: number | null
          id: number
          number_of_images: number | null
          options: Json | null
          response_payload: Json | null
          scraping_timestamp: string | null
          screenshot_metadata: Json | null
          screenshots_paths: string[] | null
          session_id: string | null
          success: boolean | null
          title: string | null
          updated_at: string | null
          url: string
        }
        Insert: {
          created_at?: string | null
          duration_seconds?: number | null
          id?: number
          number_of_images?: number | null
          options?: Json | null
          response_payload?: Json | null
          scraping_timestamp?: string | null
          screenshot_metadata?: Json | null
          screenshots_paths?: string[] | null
          session_id?: string | null
          success?: boolean | null
          title?: string | null
          updated_at?: string | null
          url: string
        }
        Update: {
          created_at?: string | null
          duration_seconds?: number | null
          id?: number
          number_of_images?: number | null
          options?: Json | null
          response_payload?: Json | null
          scraping_timestamp?: string | null
          screenshot_metadata?: Json | null
          screenshots_paths?: string[] | null
          session_id?: string | null
          success?: boolean | null
          title?: string | null
          updated_at?: string | null
          url?: string
        }
        Relationships: []
      }
      scraping_error_logs: {
        Row: {
          created_at: string | null
          error_details: Json | null
          error_message: string
          failed_at: string | null
          id: number
          last_retry_at: string | null
          number_of_images: number | null
          options: Json | null
          response_payload: Json | null
          retry_count: number | null
          session_id: string | null
          status: string | null
          title: string | null
          updated_at: string | null
          url: string
        }
        Insert: {
          created_at?: string | null
          error_details?: Json | null
          error_message: string
          failed_at?: string | null
          id?: number
          last_retry_at?: string | null
          number_of_images?: number | null
          options?: Json | null
          response_payload?: Json | null
          retry_count?: number | null
          session_id?: string | null
          status?: string | null
          title?: string | null
          updated_at?: string | null
          url: string
        }
        Update: {
          created_at?: string | null
          error_details?: Json | null
          error_message?: string
          failed_at?: string | null
          id?: number
          last_retry_at?: string | null
          number_of_images?: number | null
          options?: Json | null
          response_payload?: Json | null
          retry_count?: number | null
          session_id?: string | null
          status?: string | null
          title?: string | null
          updated_at?: string | null
          url?: string
        }
        Relationships: []
      }
      threads: {
        Row: {
          id: number
          image_url: string
          markup_id: number | null
          project_id: number | null
        }
        Insert: {
          id?: number
          image_url: string
          markup_id?: number | null
          project_id?: number | null
        }
        Update: {
          id?: number
          image_url?: string
          markup_id?: number | null
          project_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "threads_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          created_at: string
          email: string
          id: string
          name: string
          password_hash: string
          role: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          name: string
          password_hash: string
          role: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          name?: string
          password_hash?: string
          role?: string
        }
        Relationships: []
      }
      comment_replies: {
        Row: {
          id: string
          comment_id: string
          user_name: string
          content: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          comment_id: string
          user_name: string
          content: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          comment_id?: string
          user_name?: string
          content?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "comment_replies_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "markup_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      comment_attachments: {
        Row: {
          id: string
          comment_id: string
          project_id: string
          storage_path: string
          original_filename: string
          mime_type: string
          file_size_bytes: number
          created_at: string
          uploader_role: 'team' | 'customer'
          uploader_name: string | null
        }
        Insert: {
          id?: string
          comment_id: string
          project_id: string
          storage_path: string
          original_filename: string
          mime_type: string
          file_size_bytes: number
          created_at?: string
          uploader_role?: 'team' | 'customer'
          uploader_name?: string | null
        }
        Update: {
          id?: string
          comment_id?: string
          project_id?: string
          storage_path?: string
          original_filename?: string
          mime_type?: string
          file_size_bytes?: number
          created_at?: string
          uploader_role?: 'team' | 'customer'
          uploader_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comment_attachments_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "markup_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comment_attachments_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "markup_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_access: {
        Row: {
          id: string
          project_id: string
          user_email: string
          granted_by: string | null
          granted_at: string
        }
        Insert: {
          id?: string
          project_id: string
          user_email: string
          granted_by?: string | null
          granted_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          user_email?: string
          granted_by?: string | null
          granted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_access_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "markup_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      markup_drawings: {
        Row: {
          id: string
          thread_id: string
          drawing_data: Json
          created_by: string
          is_duplicated: boolean
          original_drawing_id: string | null
          metadata: Json | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          thread_id: string
          drawing_data: Json
          created_by: string
          is_duplicated?: boolean
          original_drawing_id?: string | null
          metadata?: Json | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          thread_id?: string
          drawing_data?: Json
          created_by?: string
          is_duplicated?: boolean
          original_drawing_id?: string | null
          metadata?: Json | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "markup_drawings_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "markup_threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "markup_drawings_original_drawing_id_fkey"
            columns: ["original_drawing_id"]
            isOneToOne: false
            referencedRelation: "markup_drawings"
            referencedColumns: ["id"]
          },
        ]
      }
      share_links: {
        Row: {
          id: string
          token: string
          resource_type: Database["public"]["Enums"]["share_resource_type"]
          resource_id: string
          permissions: Database["public"]["Enums"]["share_permission_type"]
          created_by: string
          expires_at: string | null
          is_active: boolean
          access_count: number
          last_accessed_at: string | null
          metadata: Json | null
          created_at: string
        }
        Insert: {
          id?: string
          token: string
          resource_type: Database["public"]["Enums"]["share_resource_type"]
          resource_id: string
          permissions?: Database["public"]["Enums"]["share_permission_type"]
          created_by: string
          expires_at?: string | null
          is_active?: boolean
          access_count?: number
          last_accessed_at?: string | null
          metadata?: Json | null
          created_at?: string
        }
        Update: {
          id?: string
          token?: string
          resource_type?: Database["public"]["Enums"]["share_resource_type"]
          resource_id?: string
          permissions?: Database["public"]["Enums"]["share_permission_type"]
          created_by?: string
          expires_at?: string | null
          is_active?: boolean
          access_count?: number
          last_accessed_at?: string | null
          metadata?: Json | null
          created_at?: string
        }
        Relationships: []
      }
      panorama_projects: {
        Row: {
          id: string
          project_name: string
          preview_url: string | null
          raw_payload: Json | null
          total_images: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          project_name: string
          preview_url?: string | null
          raw_payload?: Json | null
          total_images?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          project_name?: string
          preview_url?: string | null
          raw_payload?: Json | null
          total_images?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      panorama_images: {
        Row: {
          id: string
          panorama_project_id: string
          image_path: string
          image_filename: string | null
          name: string | null
          image_index: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          panorama_project_id: string
          image_path: string
          image_filename?: string | null
          name?: string | null
          image_index?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          panorama_project_id?: string
          image_path?: string
          image_filename?: string | null
          name?: string | null
          image_index?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "panorama_images_panorama_project_id_fkey"
            columns: ["panorama_project_id"]
            isOneToOne: false
            referencedRelation: "panorama_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      panorama_comments: {
        Row: {
          id: string
          panorama_image_id: string
          pin_number: number
          display_number: number | null
          content: string
          user_name: string
          pitch: number
          yaw: number
          status: string | null
          type: string | null
          parent_comment_id: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id: string
          panorama_image_id: string
          pin_number: number
          display_number?: number | null
          content: string
          user_name: string
          pitch: number
          yaw: number
          status?: string | null
          type?: string | null
          parent_comment_id?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          panorama_image_id?: string
          pin_number?: number
          display_number?: number | null
          content?: string
          user_name?: string
          pitch?: number
          yaw?: number
          status?: string | null
          type?: string | null
          parent_comment_id?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "panorama_comments_panorama_image_id_fkey"
            columns: ["panorama_image_id"]
            isOneToOne: false
            referencedRelation: "panorama_images"
            referencedColumns: ["id"]
          },
        ]
      }
      panorama_project_access: {
        Row: {
          id: string
          panorama_project_id: string
          user_email: string
          granted_by: string | null
          granted_at: string | null
        }
        Insert: {
          id?: string
          panorama_project_id: string
          user_email: string
          granted_by?: string | null
          granted_at?: string | null
        }
        Update: {
          id?: string
          panorama_project_id?: string
          user_email?: string
          granted_by?: string | null
          granted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "panorama_project_access_panorama_project_id_fkey"
            columns: ["panorama_project_id"]
            isOneToOne: false
            referencedRelation: "panorama_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_projects: {
        Row: {
          floor_plan_path: string | null
          id: string
          project_name: string
          description: string | null
          preview_url: string | null
          start_scene_id: string | null
          total_scenes: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          floor_plan_path?: string | null
          id?: string
          project_name: string
          description?: string | null
          preview_url?: string | null
          start_scene_id?: string | null
          total_scenes?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          floor_plan_path?: string | null
          id?: string
          project_name?: string
          description?: string | null
          preview_url?: string | null
          start_scene_id?: string | null
          total_scenes?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tour_projects_start_scene_fkey"
            columns: ["start_scene_id"]
            isOneToOne: false
            referencedRelation: "tour_scenes"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_scenes: {
        Row: {
          plan_x: number | null
          plan_y: number | null
          id: string
          tour_project_id: string
          name: string | null
          image_path: string
          image_filename: string | null
          scene_index: number | null
          initial_pitch: number | null
          initial_yaw: number | null
          initial_hfov: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          plan_x?: number | null
          plan_y?: number | null
          id?: string
          tour_project_id: string
          name?: string | null
          image_path: string
          image_filename?: string | null
          scene_index?: number | null
          initial_pitch?: number | null
          initial_yaw?: number | null
          initial_hfov?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          plan_x?: number | null
          plan_y?: number | null
          id?: string
          tour_project_id?: string
          name?: string | null
          image_path?: string
          image_filename?: string | null
          scene_index?: number | null
          initial_pitch?: number | null
          initial_yaw?: number | null
          initial_hfov?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tour_scenes_tour_project_id_fkey"
            columns: ["tour_project_id"]
            isOneToOne: false
            referencedRelation: "tour_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_hotspots: {
        Row: {
          id: string
          scene_id: string
          target_scene_id: string | null
          kind: string
          pitch: number
          yaw: number
          label: string | null
          body: string | null
          link_url: string | null
          target_pitch: number | null
          target_yaw: number | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id?: string
          scene_id: string
          target_scene_id?: string | null
          kind?: string
          pitch: number
          yaw: number
          label?: string | null
          body?: string | null
          link_url?: string | null
          target_pitch?: number | null
          target_yaw?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          scene_id?: string
          target_scene_id?: string | null
          kind?: string
          pitch?: number
          yaw?: number
          label?: string | null
          body?: string | null
          link_url?: string | null
          target_pitch?: number | null
          target_yaw?: number | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tour_hotspots_scene_id_fkey"
            columns: ["scene_id"]
            isOneToOne: false
            referencedRelation: "tour_scenes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tour_hotspots_target_scene_id_fkey"
            columns: ["target_scene_id"]
            isOneToOne: false
            referencedRelation: "tour_scenes"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_comments: {
        Row: {
          id: string
          tour_project_id: string
          scene_id: string | null
          pin_number: number
          display_number: number | null
          content: string
          user_name: string
          pitch: number
          yaw: number
          hfov: number | null
          status: string | null
          type: string | null
          parent_comment_id: string | null
          author_role: string | null
          created_at: string | null
          updated_at: string | null
        }
        Insert: {
          id: string
          tour_project_id: string
          scene_id?: string | null
          pin_number: number
          display_number?: number | null
          content: string
          user_name: string
          pitch: number
          yaw: number
          hfov?: number | null
          status?: string | null
          type?: string | null
          parent_comment_id?: string | null
          author_role?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Update: {
          id?: string
          tour_project_id?: string
          scene_id?: string | null
          pin_number?: number
          display_number?: number | null
          content?: string
          user_name?: string
          pitch?: number
          yaw?: number
          hfov?: number | null
          status?: string | null
          type?: string | null
          parent_comment_id?: string | null
          author_role?: string | null
          created_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tour_comments_tour_project_id_fkey"
            columns: ["tour_project_id"]
            isOneToOne: false
            referencedRelation: "tour_projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tour_comments_scene_id_fkey"
            columns: ["scene_id"]
            isOneToOne: false
            referencedRelation: "tour_scenes"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_project_access: {
        Row: {
          id: string
          tour_project_id: string
          user_email: string
          granted_by: string | null
          granted_at: string | null
        }
        Insert: {
          id?: string
          tour_project_id: string
          user_email: string
          granted_by?: string | null
          granted_at?: string | null
        }
        Update: {
          id?: string
          tour_project_id?: string
          user_email?: string
          granted_by?: string | null
          granted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tour_project_access_tour_project_id_fkey"
            columns: ["tour_project_id"]
            isOneToOne: false
            referencedRelation: "tour_projects"
            referencedColumns: ["id"]
          },
        ]
      }
      website_snapshots: {
        Row: {
          asset_count: number | null
          bytes_stored: number | null
          captured_at: string | null
          created_at: string | null
          doc_height: number | null
          doc_width: number | null
          error: string | null
          html_path: string | null
          id: string
          project_id: string
          screenshot_path: string | null
          status: string
          thread_id: string | null
          updated_at: string | null
          url: string
          version: number
          viewport_width: number
        }
        Insert: {
          asset_count?: number | null
          bytes_stored?: number | null
          captured_at?: string | null
          created_at?: string | null
          doc_height?: number | null
          doc_width?: number | null
          error?: string | null
          html_path?: string | null
          id?: string
          project_id: string
          screenshot_path?: string | null
          status?: string
          thread_id?: string | null
          updated_at?: string | null
          url: string
          version?: number
          viewport_width?: number
        }
        Update: {
          asset_count?: number | null
          bytes_stored?: number | null
          captured_at?: string | null
          created_at?: string | null
          doc_height?: number | null
          doc_width?: number | null
          error?: string | null
          html_path?: string | null
          id?: string
          project_id?: string
          screenshot_path?: string | null
          status?: string
          thread_id?: string | null
          updated_at?: string | null
          url?: string
          version?: number
          viewport_width?: number
        }
        Relationships: [
          {
            foreignKeyName: "website_snapshots_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "markup_projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_snapshots_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "markup_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      website_capture_jobs: {
        Row: {
          created_at: string | null
          error: string | null
          finished_at: string | null
          id: string
          project_id: string
          requested_by: string | null
          status: string
          thread_id: string | null
          url: string
          viewport: string
        }
        Insert: {
          created_at?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          project_id: string
          requested_by?: string | null
          status?: string
          thread_id?: string | null
          url: string
          viewport?: string
        }
        Update: {
          created_at?: string | null
          error?: string | null
          finished_at?: string | null
          id?: string
          project_id?: string
          requested_by?: string | null
          status?: string
          thread_id?: string | null
          url?: string
          viewport?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_capture_jobs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "markup_projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_capture_jobs_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "markup_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      website_project_access: {
        Row: {
          granted_at: string | null
          granted_by: string | null
          id: string
          project_id: string
          user_email: string
        }
        Insert: {
          granted_at?: string | null
          granted_by?: string | null
          id?: string
          project_id: string
          user_email: string
        }
        Update: {
          granted_at?: string | null
          granted_by?: string | null
          id?: string
          project_id?: string
          user_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_project_access_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "markup_projects"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      insert_markup_payload: {
        Args: { p_payload: Json; p_scraped_data_id: number }
        Returns: string
      }
      duplicate_project: {
        Args: {
          p_source_project_id: string
          p_new_project_name: string
          p_copy_comments?: boolean
          p_copy_drawings?: boolean
          p_created_by?: string
          p_selected_thread_ids?: string[] | null
        }
        Returns: string
      }
      is_share_link_valid: {
        Args: { p_token: string }
        Returns: boolean
      }
      // Image ordering (migration 023).
      reorder_threads: {
        Args: { p_project_id: string; p_thread_ids: string[] }
        Returns: undefined
      }
      normalize_thread_order: {
        Args: { p_project_id: string }
        Returns: undefined
      }
      // Atomic project-wide comment number allocators (migration 016).
      next_comment_display_number: {
        Args: { p_project_id: string }
        Returns: number
      }
      next_comment_display_number_for_thread: {
        Args: { p_thread_id: string }
        Returns: number
      }
      increment_share_link_access: {
        Args: { p_token: string }
        Returns: undefined
      }
      get_projects_with_stats: {
        Args: {
          p_project_ids?: string[] | null
          p_search?: string | null
          p_sort?: string
          p_limit?: number
          p_offset?: number
          p_kind?: string | null
        }
        Returns: {
          id: string
          project_name: string
          markup_url: string | null
          kind: string
          site_url: string | null
          created_at: string
          updated_at: string | null
          first_image: string | null
          total_images: number
          total_comments: number
          total_resolved_comments: number
          total_commented_threads: number
          total_pending_captures: number
          total_count: number
        }[]
      }
      get_panorama_projects_with_stats: {
        Args: {
          p_project_ids?: string[] | null
          p_search?: string | null
          p_sort?: string
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          id: string
          project_name: string
          preview_url: string | null
          created_at: string
          updated_at: string | null
          first_image: string | null
          total_images: number
          total_comments: number
          total_resolved_comments: number
          total_commented_images: number
          total_count: number
        }[]
      }
      get_tour_projects_with_stats: {
        Args: {
          p_project_ids?: string[] | null
          p_search?: string | null
          p_sort?: string
          p_limit?: number
          p_offset?: number
        }
        Returns: {
          id: string
          project_name: string
          preview_url: string | null
          created_at: string
          updated_at: string | null
          first_image: string | null
          total_scenes: number
          total_hotspots: number
          total_linked_scenes: number
          total_count: number
        }[]
      }
    }
    Enums: {
      share_permission_type: "view" | "comment" | "draw_and_comment"
      share_resource_type:
        | "thread"
        | "project"
        | "panorama_project"
        | "tour_project"
        | "website_project"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
