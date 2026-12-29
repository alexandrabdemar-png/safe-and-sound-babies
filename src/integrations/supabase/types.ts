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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      bottles: {
        Row: {
          alert_minutes_before: number
          bottle_type: string
          child_id: string | null
          created_at: string
          expires_at: string
          finished_at: string | null
          id: string
          notes: string | null
          notified_at: string | null
          ounces: number | null
          started_at: string
          storage: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_minutes_before?: number
          bottle_type: string
          child_id?: string | null
          created_at?: string
          expires_at: string
          finished_at?: string | null
          id?: string
          notes?: string | null
          notified_at?: string | null
          ounces?: number | null
          started_at?: string
          storage: string
          updated_at?: string
          user_id: string
        }
        Update: {
          alert_minutes_before?: number
          bottle_type?: string
          child_id?: string | null
          created_at?: string
          expires_at?: string
          finished_at?: string | null
          id?: string
          notes?: string | null
          notified_at?: string | null
          ounces?: number | null
          started_at?: string
          storage?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bottles_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      caregiver_access: {
        Row: {
          caregiver_user_id: string
          child_id: string
          created_at: string
          id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          caregiver_user_id: string
          child_id: string
          created_at?: string
          id?: string
          role: string
        }
        Update: {
          caregiver_user_id?: string
          child_id?: string
          created_at?: string
          id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "caregiver_access_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      caregiver_invites: {
        Row: {
          accepted_at: string | null
          child_ids: string[]
          created_at: string
          expires_at: string
          id: string
          invitee_email: string
          inviter_user_id: string
          revoked_at: string | null
          role: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          child_ids: string[]
          created_at?: string
          expires_at: string
          id?: string
          invitee_email: string
          inviter_user_id: string
          revoked_at?: string | null
          role?: string
          token_hash: string
        }
        Update: {
          accepted_at?: string | null
          child_ids?: string[]
          created_at?: string
          expires_at?: string
          id?: string
          invitee_email?: string
          inviter_user_id?: string
          revoked_at?: string | null
          role?: string
          token_hash?: string
        }
        Relationships: []
      }
      category_watchlist: {
        Row: {
          category: string
          child_id: string | null
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          child_id?: string | null
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          category?: string
          child_id?: string | null
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "category_watchlist_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_completions: {
        Row: {
          created_at: string
          id: string
          item_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          item_key: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_key?: string
          user_id?: string
        }
        Relationships: []
      }
      children: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      completed_tips: {
        Row: {
          child_id: string | null
          created_at: string | null
          id: string
          tip_id: string
          user_id: string
          week_key: string
        }
        ComputedFields: never
        Insert: {
          child_id?: string | null
          created_at?: string | null
          id?: string
          tip_id: string
          user_id: string
          week_key: string
        }
        Update: {
          child_id?: string | null
          created_at?: string | null
          id?: string
          tip_id?: string
          user_id?: string
          week_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "completed_tips_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      emergency_contacts: {
        Row: {
          created_at: string
          id: string
          name: string
          phone: string
          relationship: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          phone: string
          relationship?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          phone?: string
          relationship?: string
          user_id?: string
        }
        Relationships: []
      }
      emergency_info: {
        Row: {
          allergies: string | null
          blood_type: string | null
          child_id: string
          created_at: string
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          id: string
          medications: string | null
          notes: string | null
          pediatrician_name: string | null
          pediatrician_phone: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          allergies?: string | null
          blood_type?: string | null
          child_id: string
          created_at?: string
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          id?: string
          medications?: string | null
          notes?: string | null
          pediatrician_name?: string | null
          pediatrician_phone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          allergies?: string | null
          blood_type?: string | null
          child_id?: string
          created_at?: string
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          id?: string
          medications?: string | null
          notes?: string | null
          pediatrician_name?: string | null
          pediatrician_phone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "emergency_info_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: true
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      emergency_share_links: {
        Row: {
          child_id: string
          created_at: string
          expires_at: string | null
          id: string
          revoked_at: string | null
          token_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          child_id: string
          created_at?: string
          expires_at?: string | null
          id?: string
          revoked_at?: string | null
          token_hash: string
          user_id: string
        }
        Update: {
          child_id?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          revoked_at?: string | null
          token_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "emergency_share_links_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          app_version: string | null
          category: string | null
          context: NonNullable<Json>
          created_at: string
          emailed: boolean | null
          id: string
          message: string
          ok_to_contact: boolean
          screenshot_count: number
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          category?: string | null
          context?: NonNullable<Json>
          created_at?: string
          emailed?: boolean | null
          id?: string
          message: string
          ok_to_contact?: boolean
          screenshot_count?: number
          type: string
          user_id?: string | null
        }
        Update: {
          app_version?: string | null
          category?: string | null
          context?: NonNullable<Json>
          created_at?: string
          emailed?: boolean | null
          id?: string
          message?: string
          ok_to_contact?: boolean
          screenshot_count?: number
          type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      first_foods: {
        Row: {
          barcode: string | null
          brand: string | null
          child_id: string
          created_at: string
          date_introduced: string
          food_name: string
          id: string
          ingredients: string | null
          is_allergen: boolean
          is_packaged: boolean | null
          product_id: string | null
          reaction_notes: string | null
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          brand?: string | null
          child_id: string
          created_at?: string
          date_introduced?: string
          food_name: string
          id?: string
          ingredients?: string | null
          is_allergen?: boolean
          is_packaged?: boolean | null
          product_id?: string | null
          reaction_notes?: string | null
        }
        Update: {
          barcode?: string | null
          brand?: string | null
          child_id?: string
          created_at?: string
          date_introduced?: string
          food_name?: string
          id?: string
          ingredients?: string | null
          is_allergen?: boolean
          is_packaged?: boolean | null
          product_id?: string | null
          reaction_notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "first_foods_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "first_foods_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      home_profile: {
        Row: {
          created_at: string | null
          dismissed_at: string | null
          has_car: boolean | null
          has_pet: boolean | null
          has_pool: boolean | null
          has_stairs: boolean | null
          home_type: string | null
          id: string
          in_daycare: string | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          dismissed_at?: string | null
          has_car?: boolean | null
          has_pet?: boolean | null
          has_pool?: boolean | null
          has_stairs?: boolean | null
          home_type?: string | null
          id?: string
          in_daycare?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          dismissed_at?: string | null
          has_car?: boolean | null
          has_pet?: boolean | null
          has_pool?: boolean | null
          has_stairs?: boolean | null
          home_type?: string | null
          id?: string
          in_daycare?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      insight_dismissals: {
        Row: {
          action: string
          child_id: string | null
          created_at: string
          id: string
          rule_id: string
          until: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          child_id?: string | null
          created_at?: string
          id?: string
          rule_id: string
          until?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          action?: string
          child_id?: string | null
          created_at?: string
          id?: string
          rule_id?: string
          until?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "insight_dismissals_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      lifecycle_alerts: {
        Row: {
          created_at: string
          id: string
          notification_channel: string | null
          notified_at: string | null
          product_id: string
          urgency: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          notification_channel?: string | null
          notified_at?: string | null
          product_id: string
          urgency: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          notification_channel?: string | null
          notified_at?: string | null
          product_id?: string
          urgency?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lifecycle_alerts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      milestones: {
        Row: {
          category: string | null
          child_id: string
          completed: boolean
          created_at: string
          due_date: string | null
          icon: string | null
          id: string
          logged_at: string
          notes: string | null
          photo_url: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          child_id: string
          completed?: boolean
          created_at?: string
          due_date?: string | null
          icon?: string | null
          id?: string
          logged_at?: string
          notes?: string | null
          photo_url?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          category?: string | null
          child_id?: string
          completed?: boolean
          created_at?: string
          due_date?: string | null
          icon?: string | null
          id?: string
          logged_at?: string
          notes?: string | null
          photo_url?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "milestones_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          created_at: string
          expiry_advance_days: number
          id: string
          paused_until: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expiry_advance_days?: number
          id?: string
          paused_until?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expiry_advance_days?: number
          id?: string
          paused_until?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      product_alerts: {
        Row: {
          alert_type: string
          body: string | null
          child_id: string | null
          created_at: string
          id: string
          product_id: string
          read_at: string | null
          sent_at: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_type: string
          body?: string | null
          child_id?: string | null
          created_at?: string
          id?: string
          product_id: string
          read_at?: string | null
          sent_at?: string
          title: string
          user_id: string
        }
        Update: {
          alert_type?: string
          body?: string | null
          child_id?: string | null
          created_at?: string
          id?: string
          product_id?: string
          read_at?: string | null
          sent_at?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_alerts_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_alerts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_catalog: {
        Row: {
          barcode: string
          barcode_normalized: string | null
          brand: string | null
          category: string | null
          created_at: string
          id: string
          image_url: string | null
          is_baby_product: boolean
          name: string | null
          raw: Json | null
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          barcode: string
          barcode_normalized?: never
          brand?: string | null
          category?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          is_baby_product?: boolean
          name?: string | null
          raw?: Json | null
          source: string
          updated_at?: string
        }
        Update: {
          barcode?: string
          barcode_normalized?: never
          brand?: string | null
          category?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          is_baby_product?: boolean
          name?: string | null
          raw?: Json | null
          source?: string
          updated_at?: string
        }
        Relationships: []
      }
      product_directory: {
        Row: {
          brand: string
          category: string
          created_at: string
          id: string
          name: string
          raw: Json | null
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          brand: string
          category: string
          created_at?: string
          id?: string
          name: string
          raw?: Json | null
          source?: string
          updated_at?: string
        }
        Update: {
          brand?: string
          category?: string
          created_at?: string
          id?: string
          name?: string
          raw?: Json | null
          source?: string
          updated_at?: string
        }
        Relationships: []
      }
      product_guidelines: {
        Row: {
          average_use_months: number | null
          category: string | null
          created_at: string
          id: string
          max_height_inches: number | null
          max_weight_lbs: number | null
          min_height_inches: number | null
          min_weight_lbs: number | null
          product_id: string
          recall_check_needed: boolean
          replacement_interval_months: number | null
          replacement_trigger: string | null
          size_up_trigger: string | null
          source: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          average_use_months?: number | null
          category?: string | null
          created_at?: string
          id?: string
          max_height_inches?: number | null
          max_weight_lbs?: number | null
          min_height_inches?: number | null
          min_weight_lbs?: number | null
          product_id: string
          recall_check_needed?: boolean
          replacement_interval_months?: number | null
          replacement_trigger?: string | null
          size_up_trigger?: string | null
          source?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          average_use_months?: number | null
          category?: string | null
          created_at?: string
          id?: string
          max_height_inches?: number | null
          max_weight_lbs?: number | null
          min_height_inches?: number | null
          min_weight_lbs?: number | null
          product_id?: string
          recall_check_needed?: boolean
          replacement_interval_months?: number | null
          replacement_trigger?: string | null
          size_up_trigger?: string | null
          source?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_guidelines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_recalls: {
        Row: {
          acknowledged: boolean
          created_at: string
          id: string
          not_applicable: boolean
          notification_channel: string | null
          notified_at: string | null
          notified_content_hash: string | null
          product_id: string
          recall_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged?: boolean
          created_at?: string
          id?: string
          not_applicable?: boolean
          notification_channel?: string | null
          notified_at?: string | null
          notified_content_hash?: string | null
          product_id: string
          recall_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          acknowledged?: boolean
          created_at?: string
          id?: string
          not_applicable?: boolean
          notification_channel?: string | null
          notified_at?: string | null
          notified_content_hash?: string | null
          product_id?: string
          recall_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_recalls_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_recalls_recall_id_fkey"
            columns: ["recall_id"]
            isOneToOne: false
            referencedRelation: "recalls"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          added_at: string
          barcode: string | null
          brand: string | null
          category: string | null
          child_id: string | null
          created_at: string
          expiration_date: string | null
          id: string
          lot_number: string | null
          manufacture_date: string | null
          model: string | null
          name: string
          notes: string | null
          photo_url: string | null
          predicted_replacement_date: string | null
          product_type: string
          purchased_at: string | null
          recall_checked_at: string | null
          recalled: boolean
          replace_at: string | null
          size: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          barcode?: string | null
          brand?: string | null
          category?: string | null
          child_id?: string | null
          created_at?: string
          expiration_date?: string | null
          id?: string
          lot_number?: string | null
          manufacture_date?: string | null
          model?: string | null
          name: string
          notes?: string | null
          photo_url?: string | null
          predicted_replacement_date?: string | null
          product_type?: string
          purchased_at?: string | null
          recall_checked_at?: string | null
          recalled?: boolean
          replace_at?: string | null
          size?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          added_at?: string
          barcode?: string | null
          brand?: string | null
          category?: string | null
          child_id?: string | null
          created_at?: string
          expiration_date?: string | null
          id?: string
          lot_number?: string | null
          manufacture_date?: string | null
          model?: string | null
          name?: string
          notes?: string | null
          photo_url?: string | null
          predicted_replacement_date?: string | null
          product_type?: string
          purchased_at?: string | null
          recall_checked_at?: string | null
          recalled?: boolean
          replace_at?: string | null
          size?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_child_id_fkey"
            columns: ["child_id"]
            isOneToOne: false
            referencedRelation: "children"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          apns_device_token: string | null
          avatar_url: string | null
          care_age_max_months: number | null
          care_age_min_months: number | null
          created_at: string
          display_name: string | null
          id: string
          intro_seen_at: string | null
          profile_type: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          apns_device_token?: string | null
          avatar_url?: string | null
          care_age_max_months?: number | null
          care_age_min_months?: number | null
          created_at?: string
          display_name?: string | null
          id?: string
          intro_seen_at?: string | null
          profile_type?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          apns_device_token?: string | null
          avatar_url?: string | null
          care_age_max_months?: number | null
          care_age_min_months?: number | null
          created_at?: string
          display_name?: string | null
          id?: string
          intro_seen_at?: string | null
          profile_type?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      promo_codes: {
        Row: {
          active: boolean
          code: string
          created_at: string
          free_months: number
          max_redemptions: number
          redeemed_count: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          free_months: number
          max_redemptions: number
          redeemed_count?: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          free_months?: number
          max_redemptions?: number
          redeemed_count?: number
        }
        Relationships: []
      }
      promo_redemptions: {
        Row: {
          code: string
          id: string
          pro_until: string
          redeemed_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: string
          pro_until: string
          redeemed_at?: string
          user_id: string
        }
        Update: {
          code?: string
          id?: string
          pro_until?: string
          redeemed_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_redemptions_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["code"]
          },
        ]
      }
      recall_health_checks: {
        Row: {
          checked_at: string
          checks: NonNullable<Json>
          id: string
          status: string
          trigger: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          checks: NonNullable<Json>
          id?: string
          status: string
          trigger?: string
        }
        Update: {
          checked_at?: string
          checks?: NonNullable<Json>
          id?: string
          status?: string
          trigger?: string
        }
        Relationships: []
      }
      recall_radar_dismissals: {
        Row: {
          created_at: string
          id: string
          recall_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          recall_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          recall_id?: string
          user_id?: string
        }
        Relationships: []
      }
      recall_scan_runs: {
        Row: {
          created_at: string
          duration_ms: number | null
          error: string | null
          finished_at: string | null
          id: string
          new_recalls: number | null
          notified: number | null
          products_checked: number | null
          records_fetched: number | null
          source_stats: Json | null
          started_at: string
          status: string
          total_matches: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          finished_at?: string | null
          id?: string
          new_recalls?: number | null
          notified?: number | null
          products_checked?: number | null
          records_fetched?: number | null
          source_stats?: Json | null
          started_at?: string
          status?: string
          total_matches?: number | null
        }
        Update: {
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          finished_at?: string | null
          id?: string
          new_recalls?: number | null
          notified?: number | null
          products_checked?: number | null
          records_fetched?: number | null
          source_stats?: Json | null
          started_at?: string
          status?: string
          total_matches?: number | null
        }
        Relationships: []
      }
      recall_source_status: {
        Row: {
          consecutive_failures: number
          last_attempt_at: string | null
          last_error: string | null
          last_success_at: string | null
          matches_last_run: number | null
          records_last_run: number | null
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          consecutive_failures?: number
          last_attempt_at?: string | null
          last_error?: string | null
          last_success_at?: string | null
          matches_last_run?: number | null
          records_last_run?: number | null
          source: string
          updated_at?: string
        }
        Update: {
          consecutive_failures?: number
          last_attempt_at?: string | null
          last_error?: string | null
          last_success_at?: string | null
          matches_last_run?: number | null
          records_last_run?: number | null
          source?: string
          updated_at?: string
        }
        Relationships: []
      }
      recalled_products: {
        Row: {
          barcode: string
          barcode_normalized: string | null
          brand: string | null
          category: string | null
          created_at: string
          id: string
          image_url: string | null
          is_baby_product: boolean
          name: string | null
          raw: Json | null
          recall_id: string
          safety_note: string
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          barcode: string
          barcode_normalized?: never
          brand?: string | null
          category?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          is_baby_product?: boolean
          name?: string | null
          raw?: Json | null
          recall_id: string
          safety_note: string
          source: string
          updated_at?: string
        }
        Update: {
          barcode?: string
          barcode_normalized?: never
          brand?: string | null
          category?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          is_baby_product?: boolean
          name?: string | null
          raw?: Json | null
          recall_id?: string
          safety_note?: string
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recalled_products_recall_id_fkey"
            columns: ["recall_id"]
            isOneToOne: false
            referencedRelation: "recalls"
            referencedColumns: ["id"]
          },
        ]
      }
      recalls: {
        Row: {
          affected_date_end: string | null
          affected_date_start: string | null
          brand: string | null
          category: string | null
          content_hash: string | null
          created_at: string
          description: string | null
          hazard: string | null
          hazard_fingerprint: string | null
          id: string
          image_url: string | null
          lot_pattern: string | null
          model: string | null
          official: boolean
          product_name: string | null
          recall_date: string | null
          remedy: string | null
          severity_tier: string | null
          source: string
          source_id: string | null
          title: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          affected_date_end?: string | null
          affected_date_start?: string | null
          brand?: string | null
          category?: string | null
          content_hash?: string | null
          created_at?: string
          description?: string | null
          hazard?: string | null
          hazard_fingerprint?: string | null
          id?: string
          image_url?: string | null
          lot_pattern?: string | null
          model?: string | null
          official?: boolean
          product_name?: string | null
          recall_date?: string | null
          remedy?: string | null
          severity_tier?: string | null
          source?: string
          source_id?: string | null
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          affected_date_end?: string | null
          affected_date_start?: string | null
          brand?: string | null
          category?: string | null
          content_hash?: string | null
          created_at?: string
          description?: string | null
          hazard?: string | null
          hazard_fingerprint?: string | null
          id?: string
          image_url?: string | null
          lot_pattern?: string | null
          model?: string | null
          official?: boolean
          product_name?: string | null
          recall_date?: string | null
          remedy?: string | null
          severity_tier?: string | null
          source?: string
          source_id?: string | null
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          apple_original_transaction_id: string | null
          apple_transaction_id: string | null
          cancel_at_period_end: boolean | null
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          environment: string
          id: string
          payment_provider: string
          plan: string | null
          price_id: string | null
          product_id: string | null
          status: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          apple_original_transaction_id?: string | null
          apple_transaction_id?: string | null
          cancel_at_period_end?: boolean | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          environment?: string
          id?: string
          payment_provider?: string
          plan?: string | null
          price_id?: string | null
          product_id?: string | null
          status?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          apple_original_transaction_id?: string | null
          apple_transaction_id?: string | null
          cancel_at_period_end?: boolean | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          environment?: string
          id?: string
          payment_provider?: string
          plan?: string | null
          price_id?: string | null
          product_id?: string | null
          status?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_agreements: {
        Row: {
          agreed_at: string
          id: string
          terms_version: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agreed_at?: string
          id?: string
          terms_version: string
          user_id: string
        }
        Update: {
          agreed_at?: string
          id?: string
          terms_version?: string
          user_id?: string
        }
        Relationships: []
      }
      user_notification_settings: {
        Row: {
          created_at: string
          id: string
          recalls_enabled: boolean
          replacement_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          recalls_enabled?: boolean
          replacement_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          recalls_enabled?: boolean
          replacement_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      waitlist_signups: {
        Row: {
          consented_to_emails: boolean
          created_at: string
          email: string
          first_name: string | null
          id: string
          source: string | null
          stage: string | null
        }
        ComputedFields: never
        Insert: {
          consented_to_emails: boolean
          created_at?: string
          email: string
          first_name?: string | null
          id?: string
          source?: string | null
          stage?: string | null
        }
        Update: {
          consented_to_emails?: boolean
          created_at?: string
          email?: string
          first_name?: string | null
          id?: string
          source?: string | null
          stage?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      product_search_index: {
        Row: {
          barcode: string | null
          brand: string | null
          category: string | null
          image_url: string | null
          name: string | null
          source: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      recall_brand_coverage: {
        Row: {
          brand_lower: string | null
          earliest_recall_date: string | null
          latest_recall_date: string | null
          sources_seen: number | null
          total_recalls: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      barcode_check_digit_ok: { Args: { digits: string }; Returns: boolean }
      first_food_product_name: {
        Args: { p_food_name: string }
        Returns: string
      }
      generate_milestones_for_child: {
        Args: { p_child_id: string; p_dob: string }
        Returns: undefined
      }
      has_child_access: {
        Args: { p_child_id: string; p_min_role?: string }
        Returns: boolean
      }
      has_product_access: {
        Args: { p_min_role?: string; p_product_id: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      normalize_barcode: { Args: { code: string }; Returns: string }
      record_feature_tests: {
        Args: { p_checks: Json; p_run_id: string; p_status: string }
        Returns: string
      }
      redeem_promo_code: { Args: { p_code: string }; Returns: Json }
      run_recall_health_check_now: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      set_product_recall_applicability: {
        Args: {
          p_not_applicable: boolean
          p_product_id: string
          p_source: string
          p_source_id: string
        }
        Returns: undefined
      }
      waitlist_count: { Args: Record<PropertyKey, never>; Returns: number }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
