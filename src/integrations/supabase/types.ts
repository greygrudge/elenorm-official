export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15";
  };
  public: {
    Tables: {
      abandoned_carts: {
        Row: {
          created_at: string;
          customer_name: string | null;
          email: string;
          id: string;
          item_count: number;
          items: NonNullable<Json>;
          last_activity_at: string;
          last_error: string | null;
          order_id: string | null;
          phone: string | null;
          recovered_at: string | null;
          recovery_token: string;
          remind_count: number;
          reminded_at: string | null;
          source: string | null;
          subtotal_bdt: number;
          updated_at: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          customer_name?: string | null;
          email: string;
          id?: string;
          item_count?: number;
          items?: NonNullable<Json>;
          last_activity_at?: string;
          last_error?: string | null;
          order_id?: string | null;
          phone?: string | null;
          recovered_at?: string | null;
          recovery_token?: string;
          remind_count?: number;
          reminded_at?: string | null;
          source?: string | null;
          subtotal_bdt?: number;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          customer_name?: string | null;
          email?: string;
          id?: string;
          item_count?: number;
          items?: NonNullable<Json>;
          last_activity_at?: string;
          last_error?: string | null;
          order_id?: string | null;
          phone?: string | null;
          recovered_at?: string | null;
          recovery_token?: string;
          remind_count?: number;
          reminded_at?: string | null;
          source?: string | null;
          subtotal_bdt?: number;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "abandoned_carts_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
        ];
      };
      admin_activity_log: {
        Row: {
          action: string;
          browser: string | null;
          city: string | null;
          country: string | null;
          created_at: string;
          device_type: string | null;
          entity: string | null;
          entity_id: string | null;
          id: string;
          ip_address: string | null;
          meta: Json | null;
          os: string | null;
          referrer: string | null;
          region: string | null;
          session_id: string | null;
          timezone: string | null;
          user_agent: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          browser?: string | null;
          city?: string | null;
          country?: string | null;
          created_at?: string;
          device_type?: string | null;
          entity?: string | null;
          entity_id?: string | null;
          id?: string;
          ip_address?: string | null;
          meta?: Json | null;
          os?: string | null;
          referrer?: string | null;
          region?: string | null;
          session_id?: string | null;
          timezone?: string | null;
          user_agent?: string | null;
          user_id?: string | null;
        };
        Update: {
          action?: string;
          browser?: string | null;
          city?: string | null;
          country?: string | null;
          created_at?: string;
          device_type?: string | null;
          entity?: string | null;
          entity_id?: string | null;
          id?: string;
          ip_address?: string | null;
          meta?: Json | null;
          os?: string | null;
          referrer?: string | null;
          region?: string | null;
          session_id?: string | null;
          timezone?: string | null;
          user_agent?: string | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      admin_notification_prefs: {
        Row: {
          category: Database["public"]["Enums"]["notification_category"];
          created_at: string;
          enabled: boolean;
          id: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          category: Database["public"]["Enums"]["notification_category"];
          created_at?: string;
          enabled?: boolean;
          id?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          category?: Database["public"]["Enums"]["notification_category"];
          created_at?: string;
          enabled?: boolean;
          id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      admin_notifications_log: {
        Row: {
          body: string;
          category: Database["public"]["Enums"]["notification_category"];
          created_at: string;
          delivered_count: number;
          event_type: string;
          failed_count: number;
          id: string;
          meta: NonNullable<Json>;
          skipped: boolean;
          target_user_id: string | null;
          title: string;
          url: string | null;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          category: Database["public"]["Enums"]["notification_category"];
          created_at?: string;
          delivered_count?: number;
          event_type: string;
          failed_count?: number;
          id?: string;
          meta?: NonNullable<Json>;
          skipped?: boolean;
          target_user_id?: string | null;
          title: string;
          url?: string | null;
        };
        Update: {
          body?: string;
          category?: Database["public"]["Enums"]["notification_category"];
          created_at?: string;
          delivered_count?: number;
          event_type?: string;
          failed_count?: number;
          id?: string;
          meta?: NonNullable<Json>;
          skipped?: boolean;
          target_user_id?: string | null;
          title?: string;
          url?: string | null;
        };
        Relationships: [];
      };
      admin_push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          id: string;
          last_used_at: string | null;
          p256dh: string;
          user_agent: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: string;
          last_used_at?: string | null;
          p256dh: string;
          user_agent?: string | null;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: string;
          last_used_at?: string | null;
          p256dh?: string;
          user_agent?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      ai_config: {
        Row: {
          active_model: string;
          active_provider: string;
          auto_route: boolean;
          created_at: string;
          enabled: boolean;
          fallback_model: string | null;
          fallback_provider: string | null;
          feature_routes: NonNullable<Json>;
          id: string;
          logging_enabled: boolean;
          lovable_monthly_cap: number | null;
          max_tokens: number;
          rate_limit_per_minute: number;
          temperature: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active_model?: string;
          active_provider?: string;
          auto_route?: boolean;
          created_at?: string;
          enabled?: boolean;
          fallback_model?: string | null;
          fallback_provider?: string | null;
          feature_routes?: NonNullable<Json>;
          id?: string;
          logging_enabled?: boolean;
          lovable_monthly_cap?: number | null;
          max_tokens?: number;
          rate_limit_per_minute?: number;
          temperature?: number;
          updated_at?: string;
        };
        Update: {
          active_model?: string;
          active_provider?: string;
          auto_route?: boolean;
          created_at?: string;
          enabled?: boolean;
          fallback_model?: string | null;
          fallback_provider?: string | null;
          feature_routes?: NonNullable<Json>;
          id?: string;
          logging_enabled?: boolean;
          lovable_monthly_cap?: number | null;
          max_tokens?: number;
          rate_limit_per_minute?: number;
          temperature?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      ai_history: {
        Row: {
          cost_estimate_usd: number | null;
          created_at: string;
          duration_ms: number | null;
          error: string | null;
          feature: string;
          id: string;
          model: string;
          prompt: string;
          provider: string;
          response: string | null;
          status: string;
          tokens_input: number | null;
          tokens_output: number | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          cost_estimate_usd?: number | null;
          created_at?: string;
          duration_ms?: number | null;
          error?: string | null;
          feature: string;
          id?: string;
          model: string;
          prompt: string;
          provider: string;
          response?: string | null;
          status?: string;
          tokens_input?: number | null;
          tokens_output?: number | null;
          user_id?: string | null;
        };
        Update: {
          cost_estimate_usd?: number | null;
          created_at?: string;
          duration_ms?: number | null;
          error?: string | null;
          feature?: string;
          id?: string;
          model?: string;
          prompt?: string;
          provider?: string;
          response?: string | null;
          status?: string;
          tokens_input?: number | null;
          tokens_output?: number | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      alert_deliveries: {
        Row: {
          category: string;
          channel: string;
          created_at: string;
          dedupe_key: string;
          error: string | null;
          id: string;
          latency_ms: number | null;
          meta: NonNullable<Json>;
          severity: string;
          status: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          channel: string;
          created_at?: string;
          dedupe_key: string;
          error?: string | null;
          id?: string;
          latency_ms?: number | null;
          meta?: NonNullable<Json>;
          severity: string;
          status: string;
          title: string;
        };
        Update: {
          category?: string;
          channel?: string;
          created_at?: string;
          dedupe_key?: string;
          error?: string | null;
          id?: string;
          latency_ms?: number | null;
          meta?: NonNullable<Json>;
          severity?: string;
          status?: string;
          title?: string;
        };
        Relationships: [];
      };
      analytics_event_log: {
        Row: {
          canonical_event: string | null;
          capi_http_status: number | null;
          capi_skipped: string | null;
          capi_status: string | null;
          content_ids: string[] | null;
          created_at: string;
          currency: string | null;
          custom_event: boolean;
          details: NonNullable<Json>;
          error: string | null;
          event_id: string;
          id: string;
          meta_event: string | null;
          num_items: number | null;
          page_path: string | null;
          pixel_status: string | null;
          source: string;
          transaction_id: string | null;
          value: number | null;
        };
        ComputedFields: never;
        Insert: {
          canonical_event?: string | null;
          capi_http_status?: number | null;
          capi_skipped?: string | null;
          capi_status?: string | null;
          content_ids?: string[] | null;
          created_at?: string;
          currency?: string | null;
          custom_event?: boolean;
          details?: NonNullable<Json>;
          error?: string | null;
          event_id: string;
          id?: string;
          meta_event?: string | null;
          num_items?: number | null;
          page_path?: string | null;
          pixel_status?: string | null;
          source?: string;
          transaction_id?: string | null;
          value?: number | null;
        };
        Update: {
          canonical_event?: string | null;
          capi_http_status?: number | null;
          capi_skipped?: string | null;
          capi_status?: string | null;
          content_ids?: string[] | null;
          created_at?: string;
          currency?: string | null;
          custom_event?: boolean;
          details?: NonNullable<Json>;
          error?: string | null;
          event_id?: string;
          id?: string;
          meta_event?: string | null;
          num_items?: number | null;
          page_path?: string | null;
          pixel_status?: string | null;
          source?: string;
          transaction_id?: string | null;
          value?: number | null;
        };
        Relationships: [];
      };
      api_keys: {
        Row: {
          name: string;
          updated_at: string;
          updated_by: string | null;
          value: string;
        };
        ComputedFields: never;
        Insert: {
          name: string;
          updated_at?: string;
          updated_by?: string | null;
          value: string;
        };
        Update: {
          name?: string;
          updated_at?: string;
          updated_by?: string | null;
          value?: string;
        };
        Relationships: [];
      };
      api_request_events: {
        Row: {
          browser: string | null;
          city: string | null;
          country: string | null;
          created_at: string;
          device_type: string | null;
          duration_ms: number;
          error: string | null;
          event_type: string;
          id: number;
          ip: string | null;
          language: string | null;
          meta: NonNullable<Json>;
          method: string;
          os: string | null;
          payload_bytes: number | null;
          referrer: string | null;
          region: string | null;
          requested_url: string | null;
          route: string;
          session_id: string | null;
          status: number;
          user_agent: string | null;
          user_id: string | null;
          utm_campaign: string | null;
          utm_medium: string | null;
          utm_source: string | null;
        };
        ComputedFields: never;
        Insert: {
          browser?: string | null;
          city?: string | null;
          country?: string | null;
          created_at?: string;
          device_type?: string | null;
          duration_ms: number;
          error?: string | null;
          event_type?: string;
          id?: number;
          ip?: string | null;
          language?: string | null;
          meta?: NonNullable<Json>;
          method?: string;
          os?: string | null;
          payload_bytes?: number | null;
          referrer?: string | null;
          region?: string | null;
          requested_url?: string | null;
          route: string;
          session_id?: string | null;
          status: number;
          user_agent?: string | null;
          user_id?: string | null;
          utm_campaign?: string | null;
          utm_medium?: string | null;
          utm_source?: string | null;
        };
        Update: {
          browser?: string | null;
          city?: string | null;
          country?: string | null;
          created_at?: string;
          device_type?: string | null;
          duration_ms?: number;
          error?: string | null;
          event_type?: string;
          id?: number;
          ip?: string | null;
          language?: string | null;
          meta?: NonNullable<Json>;
          method?: string;
          os?: string | null;
          payload_bytes?: number | null;
          referrer?: string | null;
          region?: string | null;
          requested_url?: string | null;
          route?: string;
          session_id?: string | null;
          status?: number;
          user_agent?: string | null;
          user_id?: string | null;
          utm_campaign?: string | null;
          utm_medium?: string | null;
          utm_source?: string | null;
        };
        Relationships: [];
      };
      audit_settings: {
        Row: {
          created_at: string;
          fraud_thresholds: NonNullable<Json>;
          id: boolean;
          retention_days: NonNullable<Json>;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          fraud_thresholds?: NonNullable<Json>;
          id?: boolean;
          retention_days?: NonNullable<Json>;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          fraud_thresholds?: NonNullable<Json>;
          id?: boolean;
          retention_days?: NonNullable<Json>;
          updated_at?: string;
        };
        Relationships: [];
      };
      automation_rules: {
        Row: {
          actions: NonNullable<Json>;
          conditions: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          description: string;
          enabled: boolean;
          id: string;
          last_result: Json | null;
          last_run_at: string | null;
          name: string;
          priority: number;
          run_count: number;
          trigger: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          actions?: NonNullable<Json>;
          conditions?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          enabled?: boolean;
          id?: string;
          last_result?: Json | null;
          last_run_at?: string | null;
          name: string;
          priority?: number;
          run_count?: number;
          trigger: string;
          updated_at?: string;
        };
        Update: {
          actions?: NonNullable<Json>;
          conditions?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          enabled?: boolean;
          id?: string;
          last_result?: Json | null;
          last_run_at?: string | null;
          name?: string;
          priority?: number;
          run_count?: number;
          trigger?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      back_in_stock_subscriptions: {
        Row: {
          cancelled_at: string | null;
          created_at: string;
          email: string;
          id: string;
          last_error: string | null;
          notified_at: string | null;
          notify_attempts: number;
          product_id: string;
          source: string;
          user_id: string | null;
          variant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          cancelled_at?: string | null;
          created_at?: string;
          email: string;
          id?: string;
          last_error?: string | null;
          notified_at?: string | null;
          notify_attempts?: number;
          product_id: string;
          source?: string;
          user_id?: string | null;
          variant_id?: string | null;
        };
        Update: {
          cancelled_at?: string | null;
          created_at?: string;
          email?: string;
          id?: string;
          last_error?: string | null;
          notified_at?: string | null;
          notify_attempts?: number;
          product_id?: string;
          source?: string;
          user_id?: string | null;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "back_in_stock_subscriptions_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "back_in_stock_subscriptions_variant_id_fkey";
            columns: ["variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
        ];
      };
      backup_verifications: {
        Row: {
          backup_id: string | null;
          created_at: string;
          duration_ms: number | null;
          error: string | null;
          id: string;
          integrity_ok: boolean | null;
          meta: NonNullable<Json>;
          restore_ok: boolean | null;
          size_bytes: number | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          backup_id?: string | null;
          created_at?: string;
          duration_ms?: number | null;
          error?: string | null;
          id?: string;
          integrity_ok?: boolean | null;
          meta?: NonNullable<Json>;
          restore_ok?: boolean | null;
          size_bytes?: number | null;
          status: string;
        };
        Update: {
          backup_id?: string | null;
          created_at?: string;
          duration_ms?: number | null;
          error?: string | null;
          id?: string;
          integrity_ok?: boolean | null;
          meta?: NonNullable<Json>;
          restore_ok?: boolean | null;
          size_bytes?: number | null;
          status?: string;
        };
        Relationships: [];
      };
      blocked_ips: {
        Row: {
          blocked_by: string | null;
          blocked_until: string | null;
          created_at: string;
          id: string;
          ip_address: string;
          is_active: boolean;
          metadata: NonNullable<Json>;
          reason: string;
          risk_score: number;
          threat_type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          blocked_by?: string | null;
          blocked_until?: string | null;
          created_at?: string;
          id?: string;
          ip_address: string;
          is_active?: boolean;
          metadata?: NonNullable<Json>;
          reason: string;
          risk_score?: number;
          threat_type?: string;
          updated_at?: string;
        };
        Update: {
          blocked_by?: string | null;
          blocked_until?: string | null;
          created_at?: string;
          id?: string;
          ip_address?: string;
          is_active?: boolean;
          metadata?: NonNullable<Json>;
          reason?: string;
          risk_score?: number;
          threat_type?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      broadcast_campaigns: {
        Row: {
          banner_config: NonNullable<Json>;
          channels: string[];
          clicked_count: number;
          completed_at: string | null;
          content_html: string | null;
          content_text: string;
          created_at: string;
          created_by: string | null;
          cta_label: string | null;
          cta_url: string | null;
          delivered_count: number;
          failed_count: number;
          id: string;
          opened_count: number;
          preview_text: string | null;
          scheduled_for: string | null;
          segment_filter_json: NonNullable<Json>;
          segment_target: string;
          sent_count: number;
          started_at: string | null;
          status: string;
          subject: string | null;
          title: string;
          total_recipients: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          banner_config?: NonNullable<Json>;
          channels?: string[];
          clicked_count?: number;
          completed_at?: string | null;
          content_html?: string | null;
          content_text: string;
          created_at?: string;
          created_by?: string | null;
          cta_label?: string | null;
          cta_url?: string | null;
          delivered_count?: number;
          failed_count?: number;
          id?: string;
          opened_count?: number;
          preview_text?: string | null;
          scheduled_for?: string | null;
          segment_filter_json?: NonNullable<Json>;
          segment_target?: string;
          sent_count?: number;
          started_at?: string | null;
          status?: string;
          subject?: string | null;
          title: string;
          total_recipients?: number;
          updated_at?: string;
        };
        Update: {
          banner_config?: NonNullable<Json>;
          channels?: string[];
          clicked_count?: number;
          completed_at?: string | null;
          content_html?: string | null;
          content_text?: string;
          created_at?: string;
          created_by?: string | null;
          cta_label?: string | null;
          cta_url?: string | null;
          delivered_count?: number;
          failed_count?: number;
          id?: string;
          opened_count?: number;
          preview_text?: string | null;
          scheduled_for?: string | null;
          segment_filter_json?: NonNullable<Json>;
          segment_target?: string;
          sent_count?: number;
          started_at?: string | null;
          status?: string;
          subject?: string | null;
          title?: string;
          total_recipients?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      broadcast_recipients: {
        Row: {
          campaign_id: string;
          created_at: string;
          customer_id: string | null;
          error_message: string | null;
          id: string;
          metadata: NonNullable<Json>;
          recipient_key: string;
          recipient_type: string;
          sent_at: string | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          customer_id?: string | null;
          error_message?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          recipient_key: string;
          recipient_type?: string;
          sent_at?: string | null;
          status?: string;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          customer_id?: string | null;
          error_message?: string | null;
          id?: string;
          metadata?: NonNullable<Json>;
          recipient_key?: string;
          recipient_type?: string;
          sent_at?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "broadcast_recipients_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "broadcast_campaigns";
            referencedColumns: ["id"];
          },
        ];
      };
      capacity_snapshots: {
        Row: {
          created_at: string;
          id: string;
          meta: NonNullable<Json>;
          metric: string;
          unit: string | null;
          value: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          metric: string;
          unit?: string | null;
          value: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          metric?: string;
          unit?: string | null;
          value?: number;
        };
        Relationships: [];
      };
      clarity_export_cache: {
        Row: {
          by_device: NonNullable<Json>;
          by_url: NonNullable<Json>;
          calls_used_today: number;
          day_utc: string;
          id: string;
          last_error: string | null;
          last_fetched_at: string | null;
          num_of_days: number;
          summary: NonNullable<Json>;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          by_device?: NonNullable<Json>;
          by_url?: NonNullable<Json>;
          calls_used_today?: number;
          day_utc?: string;
          id?: string;
          last_error?: string | null;
          last_fetched_at?: string | null;
          num_of_days?: number;
          summary?: NonNullable<Json>;
          updated_at?: string;
        };
        Update: {
          by_device?: NonNullable<Json>;
          by_url?: NonNullable<Json>;
          calls_used_today?: number;
          day_utc?: string;
          id?: string;
          last_error?: string | null;
          last_fetched_at?: string | null;
          num_of_days?: number;
          summary?: NonNullable<Json>;
          updated_at?: string;
        };
        Relationships: [];
      };
      cms_block_templates: {
        Row: {
          config: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          description: string | null;
          id: string;
          kind: string;
          name: string;
          responsive: NonNullable<Json>;
          tags: string[];
          thumbnail_url: string | null;
          updated_at: string;
          usage_count: number;
          visibility_rules: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          config?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          kind: string;
          name: string;
          responsive?: NonNullable<Json>;
          tags?: string[];
          thumbnail_url?: string | null;
          updated_at?: string;
          usage_count?: number;
          visibility_rules?: NonNullable<Json>;
        };
        Update: {
          config?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          kind?: string;
          name?: string;
          responsive?: NonNullable<Json>;
          tags?: string[];
          thumbnail_url?: string | null;
          updated_at?: string;
          usage_count?: number;
          visibility_rules?: NonNullable<Json>;
        };
        Relationships: [];
      };
      cms_events: {
        Row: {
          block_id: string | null;
          block_kind: string | null;
          created_at: string;
          device: string | null;
          event_type: string;
          experiment_key: string | null;
          id: number;
          meta: NonNullable<Json>;
          page_slug: string | null;
          product_id: string | null;
          session_id: string | null;
          user_id: string | null;
          variant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          block_id?: string | null;
          block_kind?: string | null;
          created_at?: string;
          device?: string | null;
          event_type: string;
          experiment_key?: string | null;
          id?: number;
          meta?: NonNullable<Json>;
          page_slug?: string | null;
          product_id?: string | null;
          session_id?: string | null;
          user_id?: string | null;
          variant_id?: string | null;
        };
        Update: {
          block_id?: string | null;
          block_kind?: string | null;
          created_at?: string;
          device?: string | null;
          event_type?: string;
          experiment_key?: string | null;
          id?: number;
          meta?: NonNullable<Json>;
          page_slug?: string | null;
          product_id?: string | null;
          session_id?: string | null;
          user_id?: string | null;
          variant_id?: string | null;
        };
        Relationships: [];
      };
      cms_experience_settings: {
        Row: {
          animation_intensity: string;
          container_max_width: number;
          default_card_variant: string;
          default_image_aspect: string;
          id: boolean;
          performance_mode: string;
          reduced_motion_respect: boolean;
          scroll_behaviour: string;
          section_spacing: string;
          skeleton_style: string;
          transition_speed_ms: number;
          typography_scale: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          animation_intensity?: string;
          container_max_width?: number;
          default_card_variant?: string;
          default_image_aspect?: string;
          id?: boolean;
          performance_mode?: string;
          reduced_motion_respect?: boolean;
          scroll_behaviour?: string;
          section_spacing?: string;
          skeleton_style?: string;
          transition_speed_ms?: number;
          typography_scale?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          animation_intensity?: string;
          container_max_width?: number;
          default_card_variant?: string;
          default_image_aspect?: string;
          id?: boolean;
          performance_mode?: string;
          reduced_motion_respect?: boolean;
          scroll_behaviour?: string;
          section_spacing?: string;
          skeleton_style?: string;
          transition_speed_ms?: number;
          typography_scale?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      cms_experiment_variants: {
        Row: {
          block_overrides: NonNullable<Json>;
          created_at: string;
          experiment_id: string;
          id: string;
          key: string;
          label: string;
          weight: number;
        };
        ComputedFields: never;
        Insert: {
          block_overrides?: NonNullable<Json>;
          created_at?: string;
          experiment_id: string;
          id?: string;
          key: string;
          label: string;
          weight?: number;
        };
        Update: {
          block_overrides?: NonNullable<Json>;
          created_at?: string;
          experiment_id?: string;
          id?: string;
          key?: string;
          label?: string;
          weight?: number;
        };
        Relationships: [
          {
            foreignKeyName: "cms_experiment_variants_experiment_id_fkey";
            columns: ["experiment_id"];
            isOneToOne: false;
            referencedRelation: "cms_experiments";
            referencedColumns: ["id"];
          },
        ];
      };
      cms_experiments: {
        Row: {
          audience: NonNullable<Json>;
          created_at: string;
          ends_at: string | null;
          id: string;
          key: string;
          name: string;
          starts_at: string | null;
          status: string;
          success_metric: string | null;
          traffic_percent: number;
          updated_at: string;
          winner_variant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          audience?: NonNullable<Json>;
          created_at?: string;
          ends_at?: string | null;
          id?: string;
          key: string;
          name: string;
          starts_at?: string | null;
          status?: string;
          success_metric?: string | null;
          traffic_percent?: number;
          updated_at?: string;
          winner_variant_id?: string | null;
        };
        Update: {
          audience?: NonNullable<Json>;
          created_at?: string;
          ends_at?: string | null;
          id?: string;
          key?: string;
          name?: string;
          starts_at?: string | null;
          status?: string;
          success_metric?: string | null;
          traffic_percent?: number;
          updated_at?: string;
          winner_variant_id?: string | null;
        };
        Relationships: [];
      };
      cms_media: {
        Row: {
          alt_text: string | null;
          bytes: number | null;
          created_at: string;
          created_by: string | null;
          folder: string | null;
          height: number | null;
          id: string;
          kind: string;
          mime_type: string | null;
          provider: string;
          tags: string[];
          updated_at: string;
          url: string;
          usage_count: number;
          width: number | null;
        };
        ComputedFields: never;
        Insert: {
          alt_text?: string | null;
          bytes?: number | null;
          created_at?: string;
          created_by?: string | null;
          folder?: string | null;
          height?: number | null;
          id?: string;
          kind: string;
          mime_type?: string | null;
          provider?: string;
          tags?: string[];
          updated_at?: string;
          url: string;
          usage_count?: number;
          width?: number | null;
        };
        Update: {
          alt_text?: string | null;
          bytes?: number | null;
          created_at?: string;
          created_by?: string | null;
          folder?: string | null;
          height?: number | null;
          id?: string;
          kind?: string;
          mime_type?: string | null;
          provider?: string;
          tags?: string[];
          updated_at?: string;
          url?: string;
          usage_count?: number;
          width?: number | null;
        };
        Relationships: [];
      };
      cms_page_blocks: {
        Row: {
          config: NonNullable<Json>;
          created_at: string;
          hidden: boolean;
          id: string;
          kind: string;
          page_id: string;
          responsive: NonNullable<Json>;
          sort_order: number;
          updated_at: string;
          visibility_rules: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          config?: NonNullable<Json>;
          created_at?: string;
          hidden?: boolean;
          id?: string;
          kind: string;
          page_id: string;
          responsive?: NonNullable<Json>;
          sort_order?: number;
          updated_at?: string;
          visibility_rules?: NonNullable<Json>;
        };
        Update: {
          config?: NonNullable<Json>;
          created_at?: string;
          hidden?: boolean;
          id?: string;
          kind?: string;
          page_id?: string;
          responsive?: NonNullable<Json>;
          sort_order?: number;
          updated_at?: string;
          visibility_rules?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "cms_page_blocks_page_id_fkey";
            columns: ["page_id"];
            isOneToOne: false;
            referencedRelation: "cms_pages";
            referencedColumns: ["id"];
          },
        ];
      };
      cms_page_versions: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          note: string | null;
          page_id: string;
          snapshot: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          note?: string | null;
          page_id: string;
          snapshot: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          note?: string | null;
          page_id?: string;
          snapshot?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "cms_page_versions_page_id_fkey";
            columns: ["page_id"];
            isOneToOne: false;
            referencedRelation: "cms_pages";
            referencedColumns: ["id"];
          },
        ];
      };
      cms_pages: {
        Row: {
          author: string | null;
          canonical_url: string | null;
          created_at: string;
          created_by: string | null;
          custom_head: string | null;
          id: string;
          is_global_section: boolean;
          jsonld_schemas: NonNullable<Json>;
          keywords: string[];
          og_description: string | null;
          og_image_url: string | null;
          og_title: string | null;
          og_type: string | null;
          publish_at: string | null;
          published_at: string | null;
          robots_follow: boolean;
          robots_index: boolean;
          seo_description: string | null;
          seo_title: string | null;
          slug: string;
          status: string;
          title: string;
          twitter_card: string | null;
          twitter_image_url: string | null;
          unpublish_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          author?: string | null;
          canonical_url?: string | null;
          created_at?: string;
          created_by?: string | null;
          custom_head?: string | null;
          id?: string;
          is_global_section?: boolean;
          jsonld_schemas?: NonNullable<Json>;
          keywords?: string[];
          og_description?: string | null;
          og_image_url?: string | null;
          og_title?: string | null;
          og_type?: string | null;
          publish_at?: string | null;
          published_at?: string | null;
          robots_follow?: boolean;
          robots_index?: boolean;
          seo_description?: string | null;
          seo_title?: string | null;
          slug: string;
          status?: string;
          title: string;
          twitter_card?: string | null;
          twitter_image_url?: string | null;
          unpublish_at?: string | null;
          updated_at?: string;
        };
        Update: {
          author?: string | null;
          canonical_url?: string | null;
          created_at?: string;
          created_by?: string | null;
          custom_head?: string | null;
          id?: string;
          is_global_section?: boolean;
          jsonld_schemas?: NonNullable<Json>;
          keywords?: string[];
          og_description?: string | null;
          og_image_url?: string | null;
          og_title?: string | null;
          og_type?: string | null;
          publish_at?: string | null;
          published_at?: string | null;
          robots_follow?: boolean;
          robots_index?: boolean;
          seo_description?: string | null;
          seo_title?: string | null;
          slug?: string;
          status?: string;
          title?: string;
          twitter_card?: string | null;
          twitter_image_url?: string | null;
          unpublish_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      contact_messages: {
        Row: {
          created_at: string;
          email: string;
          id: string;
          ip_hash: string;
          message: string;
          name: string;
          order_ref: string | null;
          phone: string | null;
          status: string;
          topic: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email: string;
          id?: string;
          ip_hash: string;
          message: string;
          name: string;
          order_ref?: string | null;
          phone?: string | null;
          status?: string;
          topic: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          id?: string;
          ip_hash?: string;
          message?: string;
          name?: string;
          order_ref?: string | null;
          phone?: string | null;
          status?: string;
          topic?: string;
        };
        Relationships: [];
      };
      customer_notification_prefs: {
        Row: {
          category: Database["public"]["Enums"]["customer_notification_category"];
          email: boolean;
          in_app: boolean;
          push: boolean;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          category: Database["public"]["Enums"]["customer_notification_category"];
          email?: boolean;
          in_app?: boolean;
          push?: boolean;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          category?: Database["public"]["Enums"]["customer_notification_category"];
          email?: boolean;
          in_app?: boolean;
          push?: boolean;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      customer_notifications: {
        Row: {
          body: string;
          broadcast_id: string | null;
          category: Database["public"]["Enums"]["customer_notification_category"];
          created_at: string;
          deep_link: string | null;
          event_type: string;
          expires_at: string | null;
          id: string;
          image_url: string | null;
          metadata: NonNullable<Json>;
          read_at: string | null;
          title: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          broadcast_id?: string | null;
          category: Database["public"]["Enums"]["customer_notification_category"];
          created_at?: string;
          deep_link?: string | null;
          event_type: string;
          expires_at?: string | null;
          id?: string;
          image_url?: string | null;
          metadata?: NonNullable<Json>;
          read_at?: string | null;
          title: string;
          user_id: string;
        };
        Update: {
          body?: string;
          broadcast_id?: string | null;
          category?: Database["public"]["Enums"]["customer_notification_category"];
          created_at?: string;
          deep_link?: string | null;
          event_type?: string;
          expires_at?: string | null;
          id?: string;
          image_url?: string | null;
          metadata?: NonNullable<Json>;
          read_at?: string | null;
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      customer_profiles: {
        Row: {
          created_at: string;
          display_name: string | null;
          email: string;
          loyalty_override: string | null;
          manual_tags: string[];
          notes: string | null;
          pathao_area_id: number | null;
          pathao_city_id: number | null;
          pathao_zone_id: number | null;
          phone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name?: string | null;
          email: string;
          loyalty_override?: string | null;
          manual_tags?: string[];
          notes?: string | null;
          pathao_area_id?: number | null;
          pathao_city_id?: number | null;
          pathao_zone_id?: number | null;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          email?: string;
          loyalty_override?: string | null;
          manual_tags?: string[];
          notes?: string | null;
          pathao_area_id?: number | null;
          pathao_city_id?: number | null;
          pathao_zone_id?: number | null;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      customer_push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          id: string;
          last_used_at: string | null;
          p256dh: string;
          user_agent: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: string;
          last_used_at?: string | null;
          p256dh: string;
          user_agent?: string | null;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: string;
          last_used_at?: string | null;
          p256dh?: string;
          user_agent?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      database_backups: {
        Row: {
          created_at: string;
          created_by: string | null;
          expires_at: string | null;
          filename: string;
          format: string;
          id: string;
          metadata: NonNullable<Json>;
          row_count: number;
          sha256_checksum: string;
          size_bytes: number;
          storage_path: string | null;
          table_count: number;
          tables: string[];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          expires_at?: string | null;
          filename: string;
          format?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          row_count?: number;
          sha256_checksum: string;
          size_bytes?: number;
          storage_path?: string | null;
          table_count?: number;
          tables?: string[];
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          expires_at?: string | null;
          filename?: string;
          format?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          row_count?: number;
          sha256_checksum?: string;
          size_bytes?: number;
          storage_path?: string | null;
          table_count?: number;
          tables?: string[];
        };
        Relationships: [];
      };
      deleted_order_archive: {
        Row: {
          address: string | null;
          city: string | null;
          country: string | null;
          created_at: string;
          customer_name: string | null;
          deleted_by: string | null;
          device_fingerprint: string | null;
          district: string | null;
          email: string | null;
          id: string;
          ip_address: string | null;
          items_qty: number;
          order_created_at: string | null;
          order_id: string | null;
          order_number: string | null;
          payment_method: string | null;
          payment_status: string | null;
          phone: string | null;
          risk_level: string | null;
          risk_score: number | null;
          status: string | null;
          total_bdt: number;
          updated_at: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          city?: string | null;
          country?: string | null;
          created_at?: string;
          customer_name?: string | null;
          deleted_by?: string | null;
          device_fingerprint?: string | null;
          district?: string | null;
          email?: string | null;
          id?: string;
          ip_address?: string | null;
          items_qty?: number;
          order_created_at?: string | null;
          order_id?: string | null;
          order_number?: string | null;
          payment_method?: string | null;
          payment_status?: string | null;
          phone?: string | null;
          risk_level?: string | null;
          risk_score?: number | null;
          status?: string | null;
          total_bdt?: number;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          address?: string | null;
          city?: string | null;
          country?: string | null;
          created_at?: string;
          customer_name?: string | null;
          deleted_by?: string | null;
          device_fingerprint?: string | null;
          district?: string | null;
          email?: string | null;
          id?: string;
          ip_address?: string | null;
          items_qty?: number;
          order_created_at?: string | null;
          order_id?: string | null;
          order_number?: string | null;
          payment_method?: string | null;
          payment_status?: string | null;
          phone?: string | null;
          risk_level?: string | null;
          risk_score?: number | null;
          status?: string | null;
          total_bdt?: number;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [];
      };
      dependency_status: {
        Row: {
          created_at: string;
          dependency: string;
          error: string | null;
          id: string;
          latency_ms: number | null;
          meta: NonNullable<Json>;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          dependency: string;
          error?: string | null;
          id?: string;
          latency_ms?: number | null;
          meta?: NonNullable<Json>;
          status: string;
        };
        Update: {
          created_at?: string;
          dependency?: string;
          error?: string | null;
          id?: string;
          latency_ms?: number | null;
          meta?: NonNullable<Json>;
          status?: string;
        };
        Relationships: [];
      };
      deployments: {
        Row: {
          branch: string | null;
          build_ms: number | null;
          commit_sha: string | null;
          created_at: string;
          deployed_at: string;
          deployer: string | null;
          environment: string;
          id: string;
          meta: NonNullable<Json>;
          notes: string | null;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          branch?: string | null;
          build_ms?: number | null;
          commit_sha?: string | null;
          created_at?: string;
          deployed_at?: string;
          deployer?: string | null;
          environment?: string;
          id?: string;
          meta?: NonNullable<Json>;
          notes?: string | null;
          version: string;
        };
        Update: {
          branch?: string | null;
          build_ms?: number | null;
          commit_sha?: string | null;
          created_at?: string;
          deployed_at?: string;
          deployer?: string | null;
          environment?: string;
          id?: string;
          meta?: NonNullable<Json>;
          notes?: string | null;
          version?: string;
        };
        Relationships: [];
      };
      device_signals: {
        Row: {
          abuse_score: number;
          audio_hash: string | null;
          bot_suspected: boolean;
          browser: string | null;
          browser_version: string | null;
          cancelled_orders: number;
          canvas_hash: string | null;
          color_depth: number | null;
          cookies_enabled: boolean | null;
          created_at: string;
          device_memory: number | null;
          device_type: string | null;
          distinct_emails: number;
          distinct_phones: number;
          do_not_track: boolean | null;
          fingerprint: string;
          first_seen: string;
          first_user_id: string | null;
          fonts_hash: string | null;
          gpu_renderer: string | null;
          gpu_vendor: string | null;
          hardware_concurrency: number | null;
          hits: number;
          id: string;
          languages: string | null;
          last_city: string | null;
          last_country: string | null;
          last_ip: string | null;
          last_region: string | null;
          last_seen: string;
          last_session_id: string | null;
          last_timezone: string | null;
          last_user_id: string | null;
          notes: string | null;
          orders_count: number;
          os: string | null;
          pixel_ratio: number | null;
          platform: string | null;
          raw: NonNullable<Json>;
          screen: string | null;
          storage_available: boolean | null;
          timezone_offset: number | null;
          touch_points: number | null;
          updated_at: string;
          user_agent: string | null;
          viewport: string | null;
          webdriver: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          abuse_score?: number;
          audio_hash?: string | null;
          bot_suspected?: boolean;
          browser?: string | null;
          browser_version?: string | null;
          cancelled_orders?: number;
          canvas_hash?: string | null;
          color_depth?: number | null;
          cookies_enabled?: boolean | null;
          created_at?: string;
          device_memory?: number | null;
          device_type?: string | null;
          distinct_emails?: number;
          distinct_phones?: number;
          do_not_track?: boolean | null;
          fingerprint: string;
          first_seen?: string;
          first_user_id?: string | null;
          fonts_hash?: string | null;
          gpu_renderer?: string | null;
          gpu_vendor?: string | null;
          hardware_concurrency?: number | null;
          hits?: number;
          id?: string;
          languages?: string | null;
          last_city?: string | null;
          last_country?: string | null;
          last_ip?: string | null;
          last_region?: string | null;
          last_seen?: string;
          last_session_id?: string | null;
          last_timezone?: string | null;
          last_user_id?: string | null;
          notes?: string | null;
          orders_count?: number;
          os?: string | null;
          pixel_ratio?: number | null;
          platform?: string | null;
          raw?: NonNullable<Json>;
          screen?: string | null;
          storage_available?: boolean | null;
          timezone_offset?: number | null;
          touch_points?: number | null;
          updated_at?: string;
          user_agent?: string | null;
          viewport?: string | null;
          webdriver?: boolean | null;
        };
        Update: {
          abuse_score?: number;
          audio_hash?: string | null;
          bot_suspected?: boolean;
          browser?: string | null;
          browser_version?: string | null;
          cancelled_orders?: number;
          canvas_hash?: string | null;
          color_depth?: number | null;
          cookies_enabled?: boolean | null;
          created_at?: string;
          device_memory?: number | null;
          device_type?: string | null;
          distinct_emails?: number;
          distinct_phones?: number;
          do_not_track?: boolean | null;
          fingerprint?: string;
          first_seen?: string;
          first_user_id?: string | null;
          fonts_hash?: string | null;
          gpu_renderer?: string | null;
          gpu_vendor?: string | null;
          hardware_concurrency?: number | null;
          hits?: number;
          id?: string;
          languages?: string | null;
          last_city?: string | null;
          last_country?: string | null;
          last_ip?: string | null;
          last_region?: string | null;
          last_seen?: string;
          last_session_id?: string | null;
          last_timezone?: string | null;
          last_user_id?: string | null;
          notes?: string | null;
          orders_count?: number;
          os?: string | null;
          pixel_ratio?: number | null;
          platform?: string | null;
          raw?: NonNullable<Json>;
          screen?: string | null;
          storage_available?: boolean | null;
          timezone_offset?: number | null;
          touch_points?: number | null;
          updated_at?: string;
          user_agent?: string | null;
          viewport?: string | null;
          webdriver?: boolean | null;
        };
        Relationships: [];
      };
      email_send_log: {
        Row: {
          attempts: number;
          body_snapshot: string | null;
          created_at: string;
          error: string | null;
          event: string;
          from_email: string | null;
          id: string;
          order_id: string | null;
          provider: string | null;
          provider_id: string | null;
          status: string;
          subject: string;
          to_email: string;
          triggered_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          body_snapshot?: string | null;
          created_at?: string;
          error?: string | null;
          event: string;
          from_email?: string | null;
          id?: string;
          order_id?: string | null;
          provider?: string | null;
          provider_id?: string | null;
          status: string;
          subject: string;
          to_email: string;
          triggered_by?: string | null;
        };
        Update: {
          attempts?: number;
          body_snapshot?: string | null;
          created_at?: string;
          error?: string | null;
          event?: string;
          from_email?: string | null;
          id?: string;
          order_id?: string | null;
          provider?: string | null;
          provider_id?: string | null;
          status?: string;
          subject?: string;
          to_email?: string;
          triggered_by?: string | null;
        };
        Relationships: [];
      };
      email_template_overrides: {
        Row: {
          body_md: string;
          created_at: string;
          enabled: boolean;
          key: string;
          subject: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          body_md: string;
          created_at?: string;
          enabled?: boolean;
          key: string;
          subject: string;
          updated_at?: string;
        };
        Update: {
          body_md?: string;
          created_at?: string;
          enabled?: boolean;
          key?: string;
          subject?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      error_events: {
        Row: {
          assigned_to: string | null;
          created_at: string;
          fingerprint: string | null;
          first_seen: string;
          id: string;
          last_seen: string;
          message: string;
          meta: NonNullable<Json>;
          occurrences: number;
          resolved: boolean;
          resolved_at: string | null;
          resolved_by: string | null;
          route: string | null;
          severity: string;
          source: string;
          stack: string | null;
          status: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          assigned_to?: string | null;
          created_at?: string;
          fingerprint?: string | null;
          first_seen?: string;
          id?: string;
          last_seen?: string;
          message: string;
          meta?: NonNullable<Json>;
          occurrences?: number;
          resolved?: boolean;
          resolved_at?: string | null;
          resolved_by?: string | null;
          route?: string | null;
          severity?: string;
          source?: string;
          stack?: string | null;
          status?: string;
          user_id?: string | null;
        };
        Update: {
          assigned_to?: string | null;
          created_at?: string;
          fingerprint?: string | null;
          first_seen?: string;
          id?: string;
          last_seen?: string;
          message?: string;
          meta?: NonNullable<Json>;
          occurrences?: number;
          resolved?: boolean;
          resolved_at?: string | null;
          resolved_by?: string | null;
          route?: string | null;
          severity?: string;
          source?: string;
          stack?: string | null;
          status?: string;
          user_id?: string | null;
        };
        Relationships: [];
      };
      feature_flag_history: {
        Row: {
          after: Json | null;
          before: Json | null;
          changed_at: string;
          changed_by: string | null;
          diff: Json | null;
          flag_key: string;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          after?: Json | null;
          before?: Json | null;
          changed_at?: string;
          changed_by?: string | null;
          diff?: Json | null;
          flag_key: string;
          id?: string;
        };
        Update: {
          after?: Json | null;
          before?: Json | null;
          changed_at?: string;
          changed_by?: string | null;
          diff?: Json | null;
          flag_key?: string;
          id?: string;
        };
        Relationships: [];
      };
      feature_flags: {
        Row: {
          allowlist_emails: string[];
          allowlist_user_ids: string[];
          archived: boolean;
          audience: string;
          blocklist_emails: string[];
          blocklist_user_ids: string[];
          category: string;
          coming_soon: boolean;
          config: NonNullable<Json>;
          created_at: string;
          default_variant: string | null;
          description: string | null;
          disable_at: string | null;
          enable_at: string | null;
          enabled: boolean;
          impressions: number;
          key: string;
          kill_reason: string | null;
          kill_switch: boolean;
          label: string;
          last_evaluated_at: string | null;
          owner: string | null;
          prerequisites: string[];
          rollout_percentage: number;
          tags: string[];
          updated_at: string;
          updated_by: string | null;
          variants: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          allowlist_emails?: string[];
          allowlist_user_ids?: string[];
          archived?: boolean;
          audience?: string;
          blocklist_emails?: string[];
          blocklist_user_ids?: string[];
          category?: string;
          coming_soon?: boolean;
          config?: NonNullable<Json>;
          created_at?: string;
          default_variant?: string | null;
          description?: string | null;
          disable_at?: string | null;
          enable_at?: string | null;
          enabled?: boolean;
          impressions?: number;
          key: string;
          kill_reason?: string | null;
          kill_switch?: boolean;
          label: string;
          last_evaluated_at?: string | null;
          owner?: string | null;
          prerequisites?: string[];
          rollout_percentage?: number;
          tags?: string[];
          updated_at?: string;
          updated_by?: string | null;
          variants?: NonNullable<Json>;
        };
        Update: {
          allowlist_emails?: string[];
          allowlist_user_ids?: string[];
          archived?: boolean;
          audience?: string;
          blocklist_emails?: string[];
          blocklist_user_ids?: string[];
          category?: string;
          coming_soon?: boolean;
          config?: NonNullable<Json>;
          created_at?: string;
          default_variant?: string | null;
          description?: string | null;
          disable_at?: string | null;
          enable_at?: string | null;
          enabled?: boolean;
          impressions?: number;
          key?: string;
          kill_reason?: string | null;
          kill_switch?: boolean;
          label?: string;
          last_evaluated_at?: string | null;
          owner?: string | null;
          prerequisites?: string[];
          rollout_percentage?: number;
          tags?: string[];
          updated_at?: string;
          updated_by?: string | null;
          variants?: NonNullable<Json>;
        };
        Relationships: [];
      };
      geo_ip_cache: {
        Row: {
          city: string | null;
          country: string | null;
          created_at: string;
          ip: string;
          region: string | null;
          timezone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          city?: string | null;
          country?: string | null;
          created_at?: string;
          ip: string;
          region?: string | null;
          timezone?: string | null;
          updated_at?: string;
        };
        Update: {
          city?: string | null;
          country?: string | null;
          created_at?: string;
          ip?: string;
          region?: string | null;
          timezone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      health_checks: {
        Row: {
          category: string;
          created_at: string;
          error: string | null;
          http_status: number | null;
          id: string;
          latency_ms: number | null;
          meta: NonNullable<Json>;
          status: string;
          target: string;
        };
        ComputedFields: never;
        Insert: {
          category?: string;
          created_at?: string;
          error?: string | null;
          http_status?: number | null;
          id?: string;
          latency_ms?: number | null;
          meta?: NonNullable<Json>;
          status: string;
          target: string;
        };
        Update: {
          category?: string;
          created_at?: string;
          error?: string | null;
          http_status?: number | null;
          id?: string;
          latency_ms?: number | null;
          meta?: NonNullable<Json>;
          status?: string;
          target?: string;
        };
        Relationships: [];
      };
      homepage_blocks: {
        Row: {
          config: NonNullable<Json>;
          created_at: string;
          enabled: boolean;
          ends_at: string | null;
          id: string;
          sort_order: number;
          starts_at: string | null;
          type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          config?: NonNullable<Json>;
          created_at?: string;
          enabled?: boolean;
          ends_at?: string | null;
          id?: string;
          sort_order?: number;
          starts_at?: string | null;
          type: string;
          updated_at?: string;
        };
        Update: {
          config?: NonNullable<Json>;
          created_at?: string;
          enabled?: boolean;
          ends_at?: string | null;
          id?: string;
          sort_order?: number;
          starts_at?: string | null;
          type?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      identity_flags: {
        Row: {
          active: boolean;
          auto: boolean;
          created_at: string;
          created_by: string | null;
          hits: number;
          id: string;
          kind: string;
          last_hit_at: string | null;
          notes: string | null;
          reason: string;
          severity: string;
          updated_at: string;
          value: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          auto?: boolean;
          created_at?: string;
          created_by?: string | null;
          hits?: number;
          id?: string;
          kind: string;
          last_hit_at?: string | null;
          notes?: string | null;
          reason: string;
          severity?: string;
          updated_at?: string;
          value: string;
        };
        Update: {
          active?: boolean;
          auto?: boolean;
          created_at?: string;
          created_by?: string | null;
          hits?: number;
          id?: string;
          kind?: string;
          last_hit_at?: string | null;
          notes?: string | null;
          reason?: string;
          severity?: string;
          updated_at?: string;
          value?: string;
        };
        Relationships: [];
      };
      migration_jobs: {
        Row: {
          created_at: string;
          created_by: string | null;
          done: number;
          errors: NonNullable<Json>;
          failed: number;
          finished_at: string | null;
          id: string;
          kind: string;
          source_host: string | null;
          started_at: string;
          status: string;
          target_host: string | null;
          total: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          done?: number;
          errors?: NonNullable<Json>;
          failed?: number;
          finished_at?: string | null;
          id?: string;
          kind?: string;
          source_host?: string | null;
          started_at?: string;
          status?: string;
          target_host?: string | null;
          total?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          done?: number;
          errors?: NonNullable<Json>;
          failed?: number;
          finished_at?: string | null;
          id?: string;
          kind?: string;
          source_host?: string | null;
          started_at?: string;
          status?: string;
          target_host?: string | null;
          total?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      newsletter_signups: {
        Row: {
          created_at: string;
          email: string;
          id: string;
          source: string | null;
          unsubscribed_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email: string;
          id?: string;
          source?: string | null;
          unsubscribed_at?: string | null;
        };
        Update: {
          created_at?: string;
          email?: string;
          id?: string;
          source?: string | null;
          unsubscribed_at?: string | null;
        };
        Relationships: [];
      };
      notification_broadcasts: {
        Row: {
          body: string;
          category: Database["public"]["Enums"]["customer_notification_category"];
          channels: Database["public"]["Enums"]["notification_channel"][];
          created_at: string;
          created_by: string | null;
          deep_link: string | null;
          id: string;
          image_url: string | null;
          scheduled_at: string | null;
          segment: string;
          segment_user_ids: string[] | null;
          sent_at: string | null;
          stats: NonNullable<Json>;
          status: string;
          title: string;
          total_recipients: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          category: Database["public"]["Enums"]["customer_notification_category"];
          channels?: Database["public"]["Enums"]["notification_channel"][];
          created_at?: string;
          created_by?: string | null;
          deep_link?: string | null;
          id?: string;
          image_url?: string | null;
          scheduled_at?: string | null;
          segment?: string;
          segment_user_ids?: string[] | null;
          sent_at?: string | null;
          stats?: NonNullable<Json>;
          status?: string;
          title: string;
          total_recipients?: number | null;
          updated_at?: string;
        };
        Update: {
          body?: string;
          category?: Database["public"]["Enums"]["customer_notification_category"];
          channels?: Database["public"]["Enums"]["notification_channel"][];
          created_at?: string;
          created_by?: string | null;
          deep_link?: string | null;
          id?: string;
          image_url?: string | null;
          scheduled_at?: string | null;
          segment?: string;
          segment_user_ids?: string[] | null;
          sent_at?: string | null;
          stats?: NonNullable<Json>;
          status?: string;
          title?: string;
          total_recipients?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      notification_debounce: {
        Row: {
          count: number;
          first_at: string;
          key: string;
          last_at: string;
          meta: NonNullable<Json>;
          suppressed_count: number;
        };
        ComputedFields: never;
        Insert: {
          count?: number;
          first_at?: string;
          key: string;
          last_at?: string;
          meta?: NonNullable<Json>;
          suppressed_count?: number;
        };
        Update: {
          count?: number;
          first_at?: string;
          key?: string;
          last_at?: string;
          meta?: NonNullable<Json>;
          suppressed_count?: number;
        };
        Relationships: [];
      };
      notification_delivery_log: {
        Row: {
          attempted_at: string;
          channel: Database["public"]["Enums"]["notification_channel"];
          completed_at: string | null;
          error: string | null;
          id: string;
          notification_id: string | null;
          status: Database["public"]["Enums"]["notification_delivery_status"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          attempted_at?: string;
          channel: Database["public"]["Enums"]["notification_channel"];
          completed_at?: string | null;
          error?: string | null;
          id?: string;
          notification_id?: string | null;
          status?: Database["public"]["Enums"]["notification_delivery_status"];
          user_id: string;
        };
        Update: {
          attempted_at?: string;
          channel?: Database["public"]["Enums"]["notification_channel"];
          completed_at?: string | null;
          error?: string | null;
          id?: string;
          notification_id?: string | null;
          status?: Database["public"]["Enums"]["notification_delivery_status"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notification_delivery_log_notification_id_fkey";
            columns: ["notification_id"];
            isOneToOne: false;
            referencedRelation: "customer_notifications";
            referencedColumns: ["id"];
          },
        ];
      };
      notification_settings: {
        Row: {
          id: boolean;
          retention_days: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          id?: boolean;
          retention_days?: number;
          updated_at?: string;
        };
        Update: {
          id?: boolean;
          retention_days?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      observability_alerts: {
        Row: {
          affected_routes: string[] | null;
          affected_users: number | null;
          category: string;
          cause: string | null;
          confidence: number | null;
          created_at: string;
          detected_at: string;
          id: string;
          meta: NonNullable<Json>;
          resolved_at: string | null;
          severity: string;
          suggested_fix: string | null;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          affected_routes?: string[] | null;
          affected_users?: number | null;
          category: string;
          cause?: string | null;
          confidence?: number | null;
          created_at?: string;
          detected_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          resolved_at?: string | null;
          severity: string;
          suggested_fix?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          affected_routes?: string[] | null;
          affected_users?: number | null;
          category?: string;
          cause?: string | null;
          confidence?: number | null;
          created_at?: string;
          detected_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          resolved_at?: string | null;
          severity?: string;
          suggested_fix?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      order_items: {
        Row: {
          color_snapshot: string | null;
          custom_design_file_path: string | null;
          custom_design_nobg_path: string | null;
          custom_design_url: string | null;
          id: string;
          image_snapshot: string | null;
          name_snapshot: string;
          order_id: string;
          price_snapshot: number;
          product_id: string | null;
          qty: number;
          size_snapshot: string;
          sku_snapshot: string | null;
          variant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          color_snapshot?: string | null;
          custom_design_file_path?: string | null;
          custom_design_nobg_path?: string | null;
          custom_design_url?: string | null;
          id?: string;
          image_snapshot?: string | null;
          name_snapshot: string;
          order_id: string;
          price_snapshot: number;
          product_id?: string | null;
          qty: number;
          size_snapshot: string;
          sku_snapshot?: string | null;
          variant_id?: string | null;
        };
        Update: {
          color_snapshot?: string | null;
          custom_design_file_path?: string | null;
          custom_design_nobg_path?: string | null;
          custom_design_url?: string | null;
          id?: string;
          image_snapshot?: string | null;
          name_snapshot?: string;
          order_id?: string;
          price_snapshot?: number;
          product_id?: string | null;
          qty?: number;
          size_snapshot?: string;
          sku_snapshot?: string | null;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_variant_id_fkey";
            columns: ["variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
        ];
      };
      order_timeline_events: {
        Row: {
          created_at: string;
          created_by: string | null;
          event_type: string;
          id: string;
          metadata: NonNullable<Json>;
          note: string | null;
          order_id: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          event_type: string;
          id?: string;
          metadata?: NonNullable<Json>;
          note?: string | null;
          order_id: string;
          title: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          event_type?: string;
          id?: string;
          metadata?: NonNullable<Json>;
          note?: string | null;
          order_id?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_timeline_events_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
        ];
      };
      orders: {
        Row: {
          address: string;
          area: Database["public"]["Enums"]["delivery_area"];
          browser: string | null;
          city: string | null;
          country: string | null;
          courier: string | null;
          courier_data: NonNullable<Json>;
          created_at: string;
          customer_name: string;
          customer_notes: string | null;
          delivery_fee_bdt: number;
          device_fingerprint: string | null;
          device_type: string | null;
          discount_bdt: number;
          district: string | null;
          email: string | null;
          id: string;
          idempotency_key: string | null;
          internal_notes: string | null;
          invoice_number: string | null;
          ip_address: string | null;
          notes: string | null;
          order_number: string;
          os: string | null;
          pathao_area_id: number | null;
          pathao_area_name: string | null;
          pathao_city_id: number | null;
          pathao_city_name: string | null;
          pathao_consignment_id: string | null;
          pathao_last_synced_at: string | null;
          pathao_merchant_order_id: string | null;
          pathao_status: string | null;
          pathao_store_id: number | null;
          pathao_tracking_url: string | null;
          pathao_zone_id: number | null;
          pathao_zone_name: string | null;
          payment_method: string;
          payment_screenshot_url: string | null;
          payment_status: Database["public"]["Enums"]["payment_status"];
          phone: string;
          postal_code: string | null;
          promo_code_id: string | null;
          promo_snapshot: Json | null;
          region: string | null;
          review_request_sent_at: string | null;
          risk_computed_at: string | null;
          risk_factors: Json | null;
          risk_level: string | null;
          risk_score: number | null;
          session_id: string | null;
          shipping_zone_id: string | null;
          signal_snapshot: Json | null;
          status: Database["public"]["Enums"]["order_status"];
          subtotal_bdt: number;
          timezone: string | null;
          total_bdt: number;
          transaction_number: string | null;
          updated_at: string;
          user_agent: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          address: string;
          area: Database["public"]["Enums"]["delivery_area"];
          browser?: string | null;
          city?: string | null;
          country?: string | null;
          courier?: string | null;
          courier_data?: NonNullable<Json>;
          created_at?: string;
          customer_name: string;
          customer_notes?: string | null;
          delivery_fee_bdt: number;
          device_fingerprint?: string | null;
          device_type?: string | null;
          discount_bdt?: number;
          district?: string | null;
          email?: string | null;
          id?: string;
          idempotency_key?: string | null;
          internal_notes?: string | null;
          invoice_number?: string | null;
          ip_address?: string | null;
          notes?: string | null;
          order_number?: string;
          os?: string | null;
          pathao_area_id?: number | null;
          pathao_area_name?: string | null;
          pathao_city_id?: number | null;
          pathao_city_name?: string | null;
          pathao_consignment_id?: string | null;
          pathao_last_synced_at?: string | null;
          pathao_merchant_order_id?: string | null;
          pathao_status?: string | null;
          pathao_store_id?: number | null;
          pathao_tracking_url?: string | null;
          pathao_zone_id?: number | null;
          pathao_zone_name?: string | null;
          payment_method?: string;
          payment_screenshot_url?: string | null;
          payment_status?: Database["public"]["Enums"]["payment_status"];
          phone: string;
          postal_code?: string | null;
          promo_code_id?: string | null;
          promo_snapshot?: Json | null;
          region?: string | null;
          review_request_sent_at?: string | null;
          risk_computed_at?: string | null;
          risk_factors?: Json | null;
          risk_level?: string | null;
          risk_score?: number | null;
          session_id?: string | null;
          shipping_zone_id?: string | null;
          signal_snapshot?: Json | null;
          status?: Database["public"]["Enums"]["order_status"];
          subtotal_bdt: number;
          timezone?: string | null;
          total_bdt: number;
          transaction_number?: string | null;
          updated_at?: string;
          user_agent?: string | null;
          user_id?: string | null;
        };
        Update: {
          address?: string;
          area?: Database["public"]["Enums"]["delivery_area"];
          browser?: string | null;
          city?: string | null;
          country?: string | null;
          courier?: string | null;
          courier_data?: NonNullable<Json>;
          created_at?: string;
          customer_name?: string;
          customer_notes?: string | null;
          delivery_fee_bdt?: number;
          device_fingerprint?: string | null;
          device_type?: string | null;
          discount_bdt?: number;
          district?: string | null;
          email?: string | null;
          id?: string;
          idempotency_key?: string | null;
          internal_notes?: string | null;
          invoice_number?: string | null;
          ip_address?: string | null;
          notes?: string | null;
          order_number?: string;
          os?: string | null;
          pathao_area_id?: number | null;
          pathao_area_name?: string | null;
          pathao_city_id?: number | null;
          pathao_city_name?: string | null;
          pathao_consignment_id?: string | null;
          pathao_last_synced_at?: string | null;
          pathao_merchant_order_id?: string | null;
          pathao_status?: string | null;
          pathao_store_id?: number | null;
          pathao_tracking_url?: string | null;
          pathao_zone_id?: number | null;
          pathao_zone_name?: string | null;
          payment_method?: string;
          payment_screenshot_url?: string | null;
          payment_status?: Database["public"]["Enums"]["payment_status"];
          phone?: string;
          postal_code?: string | null;
          promo_code_id?: string | null;
          promo_snapshot?: Json | null;
          region?: string | null;
          review_request_sent_at?: string | null;
          risk_computed_at?: string | null;
          risk_factors?: Json | null;
          risk_level?: string | null;
          risk_score?: number | null;
          session_id?: string | null;
          shipping_zone_id?: string | null;
          signal_snapshot?: Json | null;
          status?: Database["public"]["Enums"]["order_status"];
          subtotal_bdt?: number;
          timezone?: string | null;
          total_bdt?: number;
          transaction_number?: string | null;
          updated_at?: string;
          user_agent?: string | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      pathao_reliability_cache: {
        Row: {
          created_at: string;
          expires_at: string;
          hit_count: number;
          ok: boolean;
          payload: NonNullable<Json>;
          phone: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at: string;
          hit_count?: number;
          ok?: boolean;
          payload: NonNullable<Json>;
          phone: string;
        };
        Update: {
          created_at?: string;
          expires_at?: string;
          hit_count?: number;
          ok?: boolean;
          payload?: NonNullable<Json>;
          phone?: string;
        };
        Relationships: [];
      };
      payment_methods: {
        Row: {
          account_number: string | null;
          account_type: string | null;
          code: string;
          created_at: string;
          enabled: boolean;
          id: string;
          instructions: string;
          name: string;
          qr_image_url: string | null;
          recommended: boolean;
          requires_txn: boolean;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_number?: string | null;
          account_type?: string | null;
          code: string;
          created_at?: string;
          enabled?: boolean;
          id?: string;
          instructions?: string;
          name: string;
          qr_image_url?: string | null;
          recommended?: boolean;
          requires_txn?: boolean;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          account_number?: string | null;
          account_type?: string | null;
          code?: string;
          created_at?: string;
          enabled?: boolean;
          id?: string;
          instructions?: string;
          name?: string;
          qr_image_url?: string | null;
          recommended?: boolean;
          requires_txn?: boolean;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      product_embeddings: {
        Row: {
          content_hash: string | null;
          embedding: string;
          model: string | null;
          product_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          content_hash?: string | null;
          embedding: string;
          model?: string | null;
          product_id: string;
          updated_at?: string;
        };
        Update: {
          content_hash?: string | null;
          embedding?: string;
          model?: string | null;
          product_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_embeddings_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: true;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      product_images: {
        Row: {
          created_at: string;
          id: string;
          product_id: string;
          sort_order: number;
          storage_path: string | null;
          url: string;
          variant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          product_id: string;
          sort_order?: number;
          storage_path?: string | null;
          url: string;
          variant_id?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          product_id?: string;
          sort_order?: number;
          storage_path?: string | null;
          url?: string;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "product_images_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "product_images_variant_id_fkey";
            columns: ["variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
        ];
      };
      product_variants: {
        Row: {
          color: string;
          compare_at_override_bdt: number | null;
          id: string;
          material: string | null;
          price_override_bdt: number | null;
          product_id: string;
          size: string;
          sku: string | null;
          stock: number;
          weight_g: number | null;
        };
        ComputedFields: never;
        Insert: {
          color?: string;
          compare_at_override_bdt?: number | null;
          id?: string;
          material?: string | null;
          price_override_bdt?: number | null;
          product_id: string;
          size: string;
          sku?: string | null;
          stock?: number;
          weight_g?: number | null;
        };
        Update: {
          color?: string;
          compare_at_override_bdt?: number | null;
          id?: string;
          material?: string | null;
          price_override_bdt?: number | null;
          product_id?: string;
          size?: string;
          sku?: string | null;
          stock?: number;
          weight_g?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "product_variants_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      products: {
        Row: {
          active: boolean;
          allows_custom_design: boolean;
          backorder: boolean;
          barcode: string | null;
          category: string | null;
          compare_at_price_bdt: number | null;
          created_at: string;
          description: string;
          featured: boolean;
          id: string;
          ip_review_needed: boolean;
          low_stock_threshold: number;
          name: string;
          og_image_url: string | null;
          price_bdt: number;
          returnable: boolean;
          sale_ends_at: string | null;
          sale_starts_at: string | null;
          seo_description: string | null;
          seo_title: string | null;
          sku: string | null;
          slug: string;
          updated_at: string;
          weight_g: number | null;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          allows_custom_design?: boolean;
          backorder?: boolean;
          barcode?: string | null;
          category?: string | null;
          compare_at_price_bdt?: number | null;
          created_at?: string;
          description?: string;
          featured?: boolean;
          id?: string;
          ip_review_needed?: boolean;
          low_stock_threshold?: number;
          name: string;
          og_image_url?: string | null;
          price_bdt: number;
          returnable?: boolean;
          sale_ends_at?: string | null;
          sale_starts_at?: string | null;
          seo_description?: string | null;
          seo_title?: string | null;
          sku?: string | null;
          slug: string;
          updated_at?: string;
          weight_g?: number | null;
        };
        Update: {
          active?: boolean;
          allows_custom_design?: boolean;
          backorder?: boolean;
          barcode?: string | null;
          category?: string | null;
          compare_at_price_bdt?: number | null;
          created_at?: string;
          description?: string;
          featured?: boolean;
          id?: string;
          ip_review_needed?: boolean;
          low_stock_threshold?: number;
          name?: string;
          og_image_url?: string | null;
          price_bdt?: number;
          returnable?: boolean;
          sale_ends_at?: string | null;
          sale_starts_at?: string | null;
          seo_description?: string | null;
          seo_title?: string | null;
          sku?: string | null;
          slug?: string;
          updated_at?: string;
          weight_g?: number | null;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          address: string | null;
          area: string | null;
          avatar_url: string | null;
          created_at: string;
          display_name: string | null;
          district: string | null;
          first_name: string | null;
          last_name: string | null;
          pathao_area_id: number | null;
          pathao_area_name: string | null;
          pathao_city_id: number | null;
          pathao_city_name: string | null;
          pathao_zone_id: number | null;
          pathao_zone_name: string | null;
          phone: string | null;
          postal_code: string | null;
          updated_at: string;
          user_id: string;
          username: string | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          area?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          district?: string | null;
          first_name?: string | null;
          last_name?: string | null;
          pathao_area_id?: number | null;
          pathao_area_name?: string | null;
          pathao_city_id?: number | null;
          pathao_city_name?: string | null;
          pathao_zone_id?: number | null;
          pathao_zone_name?: string | null;
          phone?: string | null;
          postal_code?: string | null;
          updated_at?: string;
          user_id: string;
          username?: string | null;
        };
        Update: {
          address?: string | null;
          area?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          district?: string | null;
          first_name?: string | null;
          last_name?: string | null;
          pathao_area_id?: number | null;
          pathao_area_name?: string | null;
          pathao_city_id?: number | null;
          pathao_city_name?: string | null;
          pathao_zone_id?: number | null;
          pathao_zone_name?: string | null;
          phone?: string | null;
          postal_code?: string | null;
          updated_at?: string;
          user_id?: string;
          username?: string | null;
        };
        Relationships: [];
      };
      promo_codes: {
        Row: {
          active: boolean;
          code: string;
          created_at: string;
          description: string | null;
          discount_type: string;
          discount_value: number;
          eligibility: string;
          ends_at: string | null;
          id: string;
          max_discount_bdt: number | null;
          max_uses: number | null;
          max_uses_per_customer: number | null;
          min_order_bdt: number | null;
          product_ids: string[];
          stackable: boolean;
          starts_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          code: string;
          created_at?: string;
          description?: string | null;
          discount_type: string;
          discount_value: number;
          eligibility?: string;
          ends_at?: string | null;
          id?: string;
          max_discount_bdt?: number | null;
          max_uses?: number | null;
          max_uses_per_customer?: number | null;
          min_order_bdt?: number | null;
          product_ids?: string[];
          stackable?: boolean;
          starts_at?: string | null;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          code?: string;
          created_at?: string;
          description?: string | null;
          discount_type?: string;
          discount_value?: number;
          eligibility?: string;
          ends_at?: string | null;
          id?: string;
          max_discount_bdt?: number | null;
          max_uses?: number | null;
          max_uses_per_customer?: number | null;
          min_order_bdt?: number | null;
          product_ids?: string[];
          stackable?: boolean;
          starts_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      promo_redemptions: {
        Row: {
          amount_bdt: number;
          created_at: string;
          customer_email: string;
          id: string;
          order_id: string | null;
          promo_code_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount_bdt: number;
          created_at?: string;
          customer_email: string;
          id?: string;
          order_id?: string | null;
          promo_code_id: string;
        };
        Update: {
          amount_bdt?: number;
          created_at?: string;
          customer_email?: string;
          id?: string;
          order_id?: string | null;
          promo_code_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "promo_redemptions_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "promo_redemptions_promo_code_id_fkey";
            columns: ["promo_code_id"];
            isOneToOne: false;
            referencedRelation: "promo_codes";
            referencedColumns: ["id"];
          },
        ];
      };
      pwa_install_events: {
        Row: {
          created_at: string;
          event: string;
          id: string;
          meta: Json | null;
          ua: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          event: string;
          id?: string;
          meta?: Json | null;
          ua?: string | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          event?: string;
          id?: string;
          meta?: Json | null;
          ua?: string | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      pwa_push_events: {
        Row: {
          created_at: string;
          event: string;
          id: string;
          meta: Json | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          event: string;
          id?: string;
          meta?: Json | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          event?: string;
          id?: string;
          meta?: Json | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      pwa_screenshots: {
        Row: {
          created_at: string;
          enabled: boolean;
          form_factor: string;
          height: number | null;
          id: string;
          label: string | null;
          orientation: string;
          sort_order: number;
          updated_at: string;
          url: string;
          width: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          enabled?: boolean;
          form_factor?: string;
          height?: number | null;
          id?: string;
          label?: string | null;
          orientation?: string;
          sort_order?: number;
          updated_at?: string;
          url: string;
          width?: number | null;
        };
        Update: {
          created_at?: string;
          enabled?: boolean;
          form_factor?: string;
          height?: number | null;
          id?: string;
          label?: string | null;
          orientation?: string;
          sort_order?: number;
          updated_at?: string;
          url?: string;
          width?: number | null;
        };
        Relationships: [];
      };
      pwa_settings: {
        Row: {
          app_name: string;
          apple_touch_url: string | null;
          background_color: string;
          background_color_dark: string;
          category: string | null;
          default_notification_title: string;
          description: string;
          display: string;
          favicon_url: string | null;
          file_handlers: Json | null;
          icon_192_url: string | null;
          icon_512_url: string | null;
          icon_maskable_url: string | null;
          icon_src_url: string | null;
          id: string;
          install_banner_enabled: boolean;
          install_prompt_enabled: boolean;
          lang: string;
          last_published_at: string | null;
          nav_bar_color: string;
          notification_accent: string;
          notification_badge_url: string | null;
          notification_icon_url: string | null;
          notification_sound_url: string | null;
          offline_bg: string;
          offline_fg: string;
          offline_illustration_url: string | null;
          offline_logo_url: string | null;
          offline_message: string;
          offline_retry_label: string;
          orientation: string;
          prompt_after_first_order: boolean;
          prompt_after_first_visit: boolean;
          prompt_after_notifications: boolean;
          prompt_after_signin: boolean;
          protocol_handlers: Json | null;
          scope: string;
          share_target: Json | null;
          short_name: string;
          splash_bg: string;
          splash_logo_url: string | null;
          splash_text: string | null;
          splash_theme: string;
          start_url: string;
          status_bar_color: string;
          theme_color: string;
          theme_color_dark: string;
          updated_at: string;
          updated_by: string | null;
          version: string | null;
        };
        ComputedFields: never;
        Insert: {
          app_name?: string;
          apple_touch_url?: string | null;
          background_color?: string;
          background_color_dark?: string;
          category?: string | null;
          default_notification_title?: string;
          description?: string;
          display?: string;
          favicon_url?: string | null;
          file_handlers?: Json | null;
          icon_192_url?: string | null;
          icon_512_url?: string | null;
          icon_maskable_url?: string | null;
          icon_src_url?: string | null;
          id?: string;
          install_banner_enabled?: boolean;
          install_prompt_enabled?: boolean;
          lang?: string;
          last_published_at?: string | null;
          nav_bar_color?: string;
          notification_accent?: string;
          notification_badge_url?: string | null;
          notification_icon_url?: string | null;
          notification_sound_url?: string | null;
          offline_bg?: string;
          offline_fg?: string;
          offline_illustration_url?: string | null;
          offline_logo_url?: string | null;
          offline_message?: string;
          offline_retry_label?: string;
          orientation?: string;
          prompt_after_first_order?: boolean;
          prompt_after_first_visit?: boolean;
          prompt_after_notifications?: boolean;
          prompt_after_signin?: boolean;
          protocol_handlers?: Json | null;
          scope?: string;
          share_target?: Json | null;
          short_name?: string;
          splash_bg?: string;
          splash_logo_url?: string | null;
          splash_text?: string | null;
          splash_theme?: string;
          start_url?: string;
          status_bar_color?: string;
          theme_color?: string;
          theme_color_dark?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: string | null;
        };
        Update: {
          app_name?: string;
          apple_touch_url?: string | null;
          background_color?: string;
          background_color_dark?: string;
          category?: string | null;
          default_notification_title?: string;
          description?: string;
          display?: string;
          favicon_url?: string | null;
          file_handlers?: Json | null;
          icon_192_url?: string | null;
          icon_512_url?: string | null;
          icon_maskable_url?: string | null;
          icon_src_url?: string | null;
          id?: string;
          install_banner_enabled?: boolean;
          install_prompt_enabled?: boolean;
          lang?: string;
          last_published_at?: string | null;
          nav_bar_color?: string;
          notification_accent?: string;
          notification_badge_url?: string | null;
          notification_icon_url?: string | null;
          notification_sound_url?: string | null;
          offline_bg?: string;
          offline_fg?: string;
          offline_illustration_url?: string | null;
          offline_logo_url?: string | null;
          offline_message?: string;
          offline_retry_label?: string;
          orientation?: string;
          prompt_after_first_order?: boolean;
          prompt_after_first_visit?: boolean;
          prompt_after_notifications?: boolean;
          prompt_after_signin?: boolean;
          protocol_handlers?: Json | null;
          scope?: string;
          share_target?: Json | null;
          short_name?: string;
          splash_bg?: string;
          splash_logo_url?: string | null;
          splash_text?: string | null;
          splash_theme?: string;
          start_url?: string;
          status_bar_color?: string;
          theme_color?: string;
          theme_color_dark?: string;
          updated_at?: string;
          updated_by?: string | null;
          version?: string | null;
        };
        Relationships: [];
      };
      pwa_settings_draft: {
        Row: {
          data: NonNullable<Json>;
          id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          data?: NonNullable<Json>;
          id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          data?: NonNullable<Json>;
          id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      pwa_settings_history: {
        Row: {
          id: string;
          note: string | null;
          published_at: string;
          published_by: string | null;
          snapshot: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          note?: string | null;
          published_at?: string;
          published_by?: string | null;
          snapshot: NonNullable<Json>;
        };
        Update: {
          id?: string;
          note?: string | null;
          published_at?: string;
          published_by?: string | null;
          snapshot?: NonNullable<Json>;
        };
        Relationships: [];
      };
      pwa_shortcuts: {
        Row: {
          created_at: string;
          description: string | null;
          enabled: boolean;
          icon_url: string | null;
          id: string;
          label: string;
          short_label: string | null;
          sort_order: number;
          updated_at: string;
          url: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          enabled?: boolean;
          icon_url?: string | null;
          id?: string;
          label: string;
          short_label?: string | null;
          sort_order?: number;
          updated_at?: string;
          url: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          enabled?: boolean;
          icon_url?: string | null;
          id?: string;
          label?: string;
          short_label?: string | null;
          sort_order?: number;
          updated_at?: string;
          url?: string;
        };
        Relationships: [];
      };
      rate_limits: {
        Row: {
          created_at: string;
          id: string;
          key: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          key: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          key?: string;
        };
        Relationships: [];
      };
      reserved_usernames: {
        Row: {
          word: string;
        };
        ComputedFields: never;
        Insert: {
          word: string;
        };
        Update: {
          word?: string;
        };
        Relationships: [];
      };
      return_requests: {
        Row: {
          admin_note: string | null;
          created_at: string;
          evidence: string[];
          id: string;
          order_id: string;
          reason: string;
          status: string;
          type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          admin_note?: string | null;
          created_at?: string;
          evidence?: string[];
          id?: string;
          order_id: string;
          reason?: string;
          status?: string;
          type: string;
          updated_at?: string;
        };
        Update: {
          admin_note?: string | null;
          created_at?: string;
          evidence?: string[];
          id?: string;
          order_id?: string;
          reason?: string;
          status?: string;
          type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "return_requests_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
        ];
      };
      reviews: {
        Row: {
          admin_reply: string | null;
          body: string;
          created_at: string;
          customer_email: string;
          customer_name: string;
          helpful_count: number;
          id: string;
          images: string[];
          order_id: string | null;
          pinned: boolean;
          product_id: string;
          rating: number;
          reviewer_name_override: string | null;
          source: string;
          status: string;
          updated_at: string;
          user_id: string | null;
          verified: boolean;
        };
        ComputedFields: never;
        Insert: {
          admin_reply?: string | null;
          body?: string;
          created_at?: string;
          customer_email: string;
          customer_name: string;
          helpful_count?: number;
          id?: string;
          images?: string[];
          order_id?: string | null;
          pinned?: boolean;
          product_id: string;
          rating: number;
          reviewer_name_override?: string | null;
          source?: string;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          verified?: boolean;
        };
        Update: {
          admin_reply?: string | null;
          body?: string;
          created_at?: string;
          customer_email?: string;
          customer_name?: string;
          helpful_count?: number;
          id?: string;
          images?: string[];
          order_id?: string | null;
          pinned?: boolean;
          product_id?: string;
          rating?: number;
          reviewer_name_override?: string | null;
          source?: string;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          verified?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: "reviews_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reviews_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      search_blocked_keywords: {
        Row: {
          created_at: string;
          id: string;
          keyword: string;
          reason: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          keyword: string;
          reason?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          keyword?: string;
          reason?: string | null;
        };
        Relationships: [];
      };
      search_boosts: {
        Row: {
          boost: number;
          created_at: string;
          entity_id: string;
          entity_type: string;
          id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          boost?: number;
          created_at?: string;
          entity_id: string;
          entity_type: string;
          id?: string;
          updated_at?: string;
        };
        Update: {
          boost?: number;
          created_at?: string;
          entity_id?: string;
          entity_type?: string;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      search_pinned: {
        Row: {
          created_at: string;
          entity_id: string;
          entity_type: string;
          id: string;
          position: number;
          query: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entity_id: string;
          entity_type: string;
          id?: string;
          position?: number;
          query: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          entity_id?: string;
          entity_type?: string;
          id?: string;
          position?: number;
          query?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      search_query_log: {
        Row: {
          country: string | null;
          created_at: string;
          id: number;
          latency_ms: number | null;
          normalized: string;
          query: string;
          results_count: number;
          session_id: string | null;
          user_id: string | null;
          zero_results: boolean;
        };
        ComputedFields: never;
        Insert: {
          country?: string | null;
          created_at?: string;
          id?: number;
          latency_ms?: number | null;
          normalized: string;
          query: string;
          results_count?: number;
          session_id?: string | null;
          user_id?: string | null;
          zero_results?: boolean;
        };
        Update: {
          country?: string | null;
          created_at?: string;
          id?: number;
          latency_ms?: number | null;
          normalized?: string;
          query?: string;
          results_count?: number;
          session_id?: string | null;
          user_id?: string | null;
          zero_results?: boolean;
        };
        Relationships: [];
      };
      search_synonyms: {
        Row: {
          created_at: string;
          id: string;
          synonyms: string[];
          term: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          synonyms?: string[];
          term: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          synonyms?: string[];
          term?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      security_events: {
        Row: {
          browser: string | null;
          browser_version: string | null;
          city: string | null;
          country: string | null;
          created_at: string;
          device_type: string | null;
          event_category: string | null;
          event_type: string;
          id: string;
          ip: string | null;
          language: string | null;
          message: string | null;
          meta: NonNullable<Json>;
          os: string | null;
          referrer: string | null;
          region: string | null;
          requested_url: string | null;
          risk_factors: Json | null;
          risk_level: string | null;
          risk_score: number | null;
          route: string | null;
          screen_resolution: string | null;
          session_id: string | null;
          severity: string;
          timezone: string | null;
          user_agent: string | null;
          user_id: string | null;
          utm_campaign: string | null;
          utm_medium: string | null;
          utm_source: string | null;
        };
        ComputedFields: never;
        Insert: {
          browser?: string | null;
          browser_version?: string | null;
          city?: string | null;
          country?: string | null;
          created_at?: string;
          device_type?: string | null;
          event_category?: string | null;
          event_type: string;
          id?: string;
          ip?: string | null;
          language?: string | null;
          message?: string | null;
          meta?: NonNullable<Json>;
          os?: string | null;
          referrer?: string | null;
          region?: string | null;
          requested_url?: string | null;
          risk_factors?: Json | null;
          risk_level?: string | null;
          risk_score?: number | null;
          route?: string | null;
          screen_resolution?: string | null;
          session_id?: string | null;
          severity?: string;
          timezone?: string | null;
          user_agent?: string | null;
          user_id?: string | null;
          utm_campaign?: string | null;
          utm_medium?: string | null;
          utm_source?: string | null;
        };
        Update: {
          browser?: string | null;
          browser_version?: string | null;
          city?: string | null;
          country?: string | null;
          created_at?: string;
          device_type?: string | null;
          event_category?: string | null;
          event_type?: string;
          id?: string;
          ip?: string | null;
          language?: string | null;
          message?: string | null;
          meta?: NonNullable<Json>;
          os?: string | null;
          referrer?: string | null;
          region?: string | null;
          requested_url?: string | null;
          risk_factors?: Json | null;
          risk_level?: string | null;
          risk_score?: number | null;
          route?: string | null;
          screen_resolution?: string | null;
          session_id?: string | null;
          severity?: string;
          timezone?: string | null;
          user_agent?: string | null;
          user_id?: string | null;
          utm_campaign?: string | null;
          utm_medium?: string | null;
          utm_source?: string | null;
        };
        Relationships: [];
      };
      shipping_zones: {
        Row: {
          created_at: string;
          districts: string[];
          enabled: boolean;
          fee_bdt: number;
          free_threshold_bdt: number | null;
          id: string;
          name: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          districts?: string[];
          enabled?: boolean;
          fee_bdt: number;
          free_threshold_bdt?: number | null;
          id?: string;
          name: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          districts?: string[];
          enabled?: boolean;
          fee_bdt?: number;
          free_threshold_bdt?: number | null;
          id?: string;
          name?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      site_settings: {
        Row: {
          key: string;
          updated_at: string;
          value: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          key: string;
          updated_at?: string;
          value?: NonNullable<Json>;
        };
        Update: {
          key?: string;
          updated_at?: string;
          value?: NonNullable<Json>;
        };
        Relationships: [];
      };
      staff_access_requests: {
        Row: {
          admin_note: string | null;
          created_at: string;
          email: string;
          id: string;
          note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          admin_note?: string | null;
          created_at?: string;
          email: string;
          id?: string;
          note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          admin_note?: string | null;
          created_at?: string;
          email?: string;
          id?: string;
          note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      stock_movements: {
        Row: {
          created_at: string;
          created_by: string | null;
          delta: number;
          id: string;
          note: string | null;
          order_id: string | null;
          product_id: string | null;
          reason: string;
          variant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          delta: number;
          id?: string;
          note?: string | null;
          order_id?: string | null;
          product_id?: string | null;
          reason: string;
          variant_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          delta?: number;
          id?: string;
          note?: string | null;
          order_id?: string | null;
          product_id?: string | null;
          reason?: string;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movements_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_variant_id_fkey";
            columns: ["variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["id"];
          },
        ];
      };
      storage_cleanup_history: {
        Row: {
          bucket: string;
          bytes_freed: number;
          created_at: string;
          details: NonNullable<Json>;
          duplicates_found: number;
          files_removed: number;
          id: string;
          initiated_by: string | null;
          notes: string | null;
          orphans_found: number;
          run_type: string;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          bucket: string;
          bytes_freed?: number;
          created_at?: string;
          details?: NonNullable<Json>;
          duplicates_found?: number;
          files_removed?: number;
          id?: string;
          initiated_by?: string | null;
          notes?: string | null;
          orphans_found?: number;
          run_type: string;
          source?: string;
        };
        Update: {
          bucket?: string;
          bytes_freed?: number;
          created_at?: string;
          details?: NonNullable<Json>;
          duplicates_found?: number;
          files_removed?: number;
          id?: string;
          initiated_by?: string | null;
          notes?: string | null;
          orphans_found?: number;
          run_type?: string;
          source?: string;
        };
        Relationships: [];
      };
      storage_quarantine: {
        Row: {
          bucket: string;
          created_at: string;
          deleted_at: string;
          id: string;
          initiated_by: string | null;
          meta: NonNullable<Json>;
          original_path: string;
          purge_after: string;
          purged_at: string | null;
          quarantine_path: string;
          restored_at: string | null;
          size: number;
          source: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bucket: string;
          created_at?: string;
          deleted_at?: string;
          id?: string;
          initiated_by?: string | null;
          meta?: NonNullable<Json>;
          original_path: string;
          purge_after: string;
          purged_at?: string | null;
          quarantine_path: string;
          restored_at?: string | null;
          size?: number;
          source?: string;
          updated_at?: string;
        };
        Update: {
          bucket?: string;
          created_at?: string;
          deleted_at?: string;
          id?: string;
          initiated_by?: string | null;
          meta?: NonNullable<Json>;
          original_path?: string;
          purge_after?: string;
          purged_at?: string | null;
          quarantine_path?: string;
          restored_at?: string | null;
          size?: number;
          source?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      storage_uploads: {
        Row: {
          content_type: string;
          created_at: string;
          deleted_at: string | null;
          folder: string;
          id: string;
          key: string;
          name: string;
          size: number;
          uploaded_by: string | null;
          url: string;
        };
        ComputedFields: never;
        Insert: {
          content_type?: string;
          created_at?: string;
          deleted_at?: string | null;
          folder?: string;
          id?: string;
          key: string;
          name: string;
          size?: number;
          uploaded_by?: string | null;
          url: string;
        };
        Update: {
          content_type?: string;
          created_at?: string;
          deleted_at?: string | null;
          folder?: string;
          id?: string;
          key?: string;
          name?: string;
          size?: number;
          uploaded_by?: string | null;
          url?: string;
        };
        Relationships: [];
      };
      support_conversations: {
        Row: {
          assigned_at: string | null;
          assigned_to: string | null;
          category: string;
          created_at: string;
          escalated_at: string | null;
          first_agent_at: string | null;
          first_agent_user_id: string | null;
          id: string;
          last_customer_at: string | null;
          last_message_preview: string | null;
          message_count: number;
          priority: number;
          session_id: string | null;
          status: string;
          title: string | null;
          updated_at: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          assigned_at?: string | null;
          assigned_to?: string | null;
          category?: string;
          created_at?: string;
          escalated_at?: string | null;
          first_agent_at?: string | null;
          first_agent_user_id?: string | null;
          id?: string;
          last_customer_at?: string | null;
          last_message_preview?: string | null;
          message_count?: number;
          priority?: number;
          session_id?: string | null;
          status?: string;
          title?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          assigned_at?: string | null;
          assigned_to?: string | null;
          category?: string;
          created_at?: string;
          escalated_at?: string | null;
          first_agent_at?: string | null;
          first_agent_user_id?: string | null;
          id?: string;
          last_customer_at?: string | null;
          last_message_preview?: string | null;
          message_count?: number;
          priority?: number;
          session_id?: string | null;
          status?: string;
          title?: string | null;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [];
      };
      support_messages: {
        Row: {
          content: string;
          conversation_id: string;
          created_at: string;
          id: string;
          meta: NonNullable<Json>;
          role: string;
        };
        ComputedFields: never;
        Insert: {
          content: string;
          conversation_id: string;
          created_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          role: string;
        };
        Update: {
          content?: string;
          conversation_id?: string;
          created_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          role?: string;
        };
        Relationships: [
          {
            foreignKeyName: "support_messages_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "support_conversations";
            referencedColumns: ["id"];
          },
        ];
      };
      synthetic_checks: {
        Row: {
          bytes: number | null;
          created_at: string;
          error: string | null;
          http_status: number | null;
          id: string;
          meta: NonNullable<Json>;
          route: string;
          status: string;
          total_ms: number | null;
          ttfb_ms: number | null;
        };
        ComputedFields: never;
        Insert: {
          bytes?: number | null;
          created_at?: string;
          error?: string | null;
          http_status?: number | null;
          id?: string;
          meta?: NonNullable<Json>;
          route: string;
          status: string;
          total_ms?: number | null;
          ttfb_ms?: number | null;
        };
        Update: {
          bytes?: number | null;
          created_at?: string;
          error?: string | null;
          http_status?: number | null;
          id?: string;
          meta?: NonNullable<Json>;
          route?: string;
          status?: string;
          total_ms?: number | null;
          ttfb_ms?: number | null;
        };
        Relationships: [];
      };
      trust_badges: {
        Row: {
          created_at: string;
          description: string;
          display_order: number;
          enabled: boolean;
          icon_name: string;
          id: string;
          link_url: string | null;
          locations: string[];
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string;
          display_order?: number;
          enabled?: boolean;
          icon_name?: string;
          id?: string;
          link_url?: string | null;
          locations?: string[];
          title: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          display_order?: number;
          enabled?: boolean;
          icon_name?: string;
          id?: string;
          link_url?: string | null;
          locations?: string[];
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      trusted_devices: {
        Row: {
          created_at: string;
          device_hash: string | null;
          fingerprint: string;
          first_seen: string;
          id: string;
          label: string | null;
          last_city: string | null;
          last_country: string | null;
          last_ip: string | null;
          last_seen: string;
          login_count: number | null;
          revoked_at: string | null;
          trusted: boolean;
          updated_at: string;
          user_agent: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          device_hash?: string | null;
          fingerprint: string;
          first_seen?: string;
          id?: string;
          label?: string | null;
          last_city?: string | null;
          last_country?: string | null;
          last_ip?: string | null;
          last_seen?: string;
          login_count?: number | null;
          revoked_at?: string | null;
          trusted?: boolean;
          updated_at?: string;
          user_agent?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          device_hash?: string | null;
          fingerprint?: string;
          first_seen?: string;
          id?: string;
          label?: string | null;
          last_city?: string | null;
          last_country?: string | null;
          last_ip?: string | null;
          last_seen?: string;
          login_count?: number | null;
          revoked_at?: string | null;
          trusted?: boolean;
          updated_at?: string;
          user_agent?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      user_recent_searches: {
        Row: {
          created_at: string;
          hits: number;
          id: string;
          last_used_at: string;
          query: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          hits?: number;
          id?: string;
          last_used_at?: string;
          query: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          hits?: number;
          id?: string;
          last_used_at?: string;
          query?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      version_logs: {
        Row: {
          affected_routes: string[];
          author: string;
          category: string;
          changes: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          id: string;
          impact_level: string;
          release_date: string;
          sort_index: number;
          summary: string;
          title: string;
          updated_at: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          affected_routes?: string[];
          author?: string;
          category?: string;
          changes?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          impact_level?: string;
          release_date?: string;
          sort_index?: number;
          summary?: string;
          title: string;
          updated_at?: string;
          version: string;
        };
        Update: {
          affected_routes?: string[];
          author?: string;
          category?: string;
          changes?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          impact_level?: string;
          release_date?: string;
          sort_index?: number;
          summary?: string;
          title?: string;
          updated_at?: string;
          version?: string;
        };
        Relationships: [];
      };
      web_vitals_events: {
        Row: {
          connection: string | null;
          created_at: string;
          device: string | null;
          id: string;
          metric: string;
          navigation_type: string | null;
          rating: string;
          route: string;
          session_id: string | null;
          user_agent: string | null;
          value: number;
        };
        ComputedFields: never;
        Insert: {
          connection?: string | null;
          created_at?: string;
          device?: string | null;
          id?: string;
          metric: string;
          navigation_type?: string | null;
          rating: string;
          route: string;
          session_id?: string | null;
          user_agent?: string | null;
          value: number;
        };
        Update: {
          connection?: string | null;
          created_at?: string;
          device?: string | null;
          id?: string;
          metric?: string;
          navigation_type?: string | null;
          rating?: string;
          route?: string;
          session_id?: string | null;
          user_agent?: string | null;
          value?: number;
        };
        Relationships: [];
      };
    };
    Views: {
      error_groups: {
        Row: {
          fingerprint: string | null;
          first_seen: string | null;
          last_seen: string | null;
          max_severity: string | null;
          message: string | null;
          occurrences: number | null;
          routes: string[] | null;
          source: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      feature_flags_public: {
        Row: {
          archived: boolean | null;
          audience: string | null;
          category: string | null;
          coming_soon: boolean | null;
          config: Json | null;
          default_variant: string | null;
          description: string | null;
          disable_at: string | null;
          enable_at: string | null;
          enabled: boolean | null;
          impressions: number | null;
          key: string | null;
          kill_reason: string | null;
          kill_switch: boolean | null;
          label: string | null;
          last_evaluated_at: string | null;
          owner: string | null;
          prerequisites: string[] | null;
          rollout_percentage: number | null;
          tags: string[] | null;
          updated_at: string | null;
          updated_by: string | null;
          variants: Json | null;
        };
        ComputedFields: never;
        Insert: {
          archived?: boolean | null;
          audience?: string | null;
          category?: string | null;
          coming_soon?: boolean | null;
          config?: Json | null;
          default_variant?: string | null;
          description?: string | null;
          disable_at?: string | null;
          enable_at?: string | null;
          enabled?: boolean | null;
          impressions?: number | null;
          key?: string | null;
          kill_reason?: string | null;
          kill_switch?: boolean | null;
          label?: string | null;
          last_evaluated_at?: string | null;
          owner?: string | null;
          prerequisites?: string[] | null;
          rollout_percentage?: number | null;
          tags?: string[] | null;
          updated_at?: string | null;
          updated_by?: string | null;
          variants?: Json | null;
        };
        Update: {
          archived?: boolean | null;
          audience?: string | null;
          category?: string | null;
          coming_soon?: boolean | null;
          config?: Json | null;
          default_variant?: string | null;
          description?: string | null;
          disable_at?: string | null;
          enable_at?: string | null;
          enabled?: boolean | null;
          impressions?: number | null;
          key?: string | null;
          kill_reason?: string | null;
          kill_switch?: boolean | null;
          label?: string | null;
          last_evaluated_at?: string | null;
          owner?: string | null;
          prerequisites?: string[] | null;
          rollout_percentage?: number | null;
          tags?: string[] | null;
          updated_at?: string | null;
          updated_by?: string | null;
          variants?: Json | null;
        };
        Relationships: [];
      };
      reviews_public: {
        Row: {
          admin_reply: string | null;
          body: string | null;
          created_at: string | null;
          customer_name: string | null;
          helpful_count: number | null;
          id: string | null;
          images: string[] | null;
          pinned: boolean | null;
          product_id: string | null;
          rating: number | null;
          status: string | null;
          verified: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          admin_reply?: string | null;
          body?: string | null;
          created_at?: string | null;
          customer_name?: string | null;
          helpful_count?: number | null;
          id?: string | null;
          images?: string[] | null;
          pinned?: boolean | null;
          product_id?: string | null;
          rating?: number | null;
          status?: string | null;
          verified?: boolean | null;
        };
        Update: {
          admin_reply?: string | null;
          body?: string | null;
          created_at?: string | null;
          customer_name?: string | null;
          helpful_count?: number | null;
          id?: string | null;
          images?: string[] | null;
          pinned?: boolean | null;
          product_id?: string | null;
          rating?: number | null;
          status?: string | null;
          verified?: boolean | null;
        };
        Relationships: [
          {
            foreignKeyName: "reviews_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Functions: {
      adjust_variant_stock: {
        Args: {
          _allow_backorder?: boolean;
          _delta: number;
          _note?: string;
          _order_id?: string;
          _reason: string;
          _variant_id: string;
        };
        Returns: number;
      };
      admin_amend_order: {
        Args: {
          _actor_user_id: string;
          _allow_backorder?: boolean;
          _delivery_fee_bdt: number;
          _discount_bdt: number;
          _items: Json;
          _order_id: string;
          _reason: string;
        };
        Returns: Json;
      };
      admin_customers_summary: {
        Args: Record<PropertyKey, never>;
        Returns: {
          address: string;
          archived_orders: number;
          avg_order_value: number;
          cancelled_count: number;
          customer_key: string;
          delivered_count: number;
          device_count: number;
          email: string;
          first_order_at: string;
          has_account: boolean;
          ip_count: number;
          items_bought: number;
          last_city: string;
          last_country: string;
          last_ip: string;
          last_order_at: string;
          loyalty_override: string;
          name: string;
          newsletter: boolean;
          notes: string;
          order_count: number;
          pending_count: number;
          phone: string;
          risk_level: string;
          risk_score: number;
          saved_address: Json;
          shared_ip_users: number;
          tags: string[];
          total_spent: number;
          user_ids: string[];
          username: string;
        }[];
      };
      admin_shared_ip_peers: {
        Args: { _ips: string[]; _self_email?: string };
        Returns: {
          ip_address: string;
          peer_email: string;
        }[];
      };
      attach_my_orders: { Args: Record<PropertyKey, never>; Returns: number };
      bootstrap_owner: { Args: Record<PropertyKey, never>; Returns: Json };
      check_rate_limit: {
        Args: { _key: string; _max: number; _window_seconds: number };
        Returns: boolean;
      };
      clone_feature_flag: {
        Args: { _new_key: string; _new_label: string; _src: string };
        Returns: undefined;
      };
      customer_notification_unread_count: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      effective_price: {
        Args: { _product_id: string; _variant_id: string };
        Returns: number;
      };
      evaluate_feature_flag: {
        Args: { _key: string; _user_id?: string };
        Returns: boolean;
      };
      evaluate_feature_flag_v2: {
        Args: { _email?: string; _key: string; _user_id?: string };
        Returns: Json;
      };
      generate_unique_username: { Args: { _seed: string }; Returns: string };
      get_bestselling_product_ids: {
        Args: { p_days?: number; p_limit?: number; p_min_units?: number };
        Returns: {
          product_id: string;
          units_sold: number;
        }[];
      };
      get_rls_posture: { Args: Record<PropertyKey, never>; Returns: Json };
      has_area_access: {
        Args: { _area: string; _mode: string; _user_id: string };
        Returns: boolean;
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      increment_flag_impression: { Args: { _key: string }; Returns: undefined };
      increment_review_helpful: {
        Args: { _review_id: string };
        Returns: number;
      };
      is_search_blocked: { Args: { _q: string }; Returns: boolean };
      is_staff: { Args: { _user_id: string }; Returns: boolean };
      is_username_available: { Args: { _username: string }; Returns: boolean };
      mark_all_notifications_read: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      purge_analytics_event_log: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      purge_api_request_events: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      purge_cms_events: { Args: Record<PropertyKey, never>; Returns: number };
      purge_expired_notifications: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      resolve_username_to_email: {
        Args: { _username: string };
        Returns: string;
      };
      reviewable_items_for_user: {
        Args: Record<PropertyKey, never>;
        Returns: {
          delivered_at: string;
          image_url: string;
          order_id: string;
          order_number: string;
          product_id: string;
          product_name: string;
          product_slug: string;
          review_id: string;
          review_status: string;
        }[];
      };
      run_data_retention: { Args: Record<PropertyKey, never>; Returns: Json };
      search_products_semantic: {
        Args: {
          _match_count?: number;
          _min_similarity?: number;
          _query_embedding: string;
        };
        Returns: {
          product_id: string;
          similarity: number;
        }[];
      };
      search_query_stats: {
        Args: { _from: string; _to: string };
        Returns: {
          avg_latency_ms: number;
          avg_results: number;
          hits: number;
          last_seen: string;
          query: string;
          zero_result_rate: number;
        }[];
      };
      security_compute_order_risk: {
        Args: { _order_id: string };
        Returns: Json;
      };
      security_customer_insights: { Args: { _user_id: string }; Returns: Json };
      security_customer_score: { Args: { _user_id: string }; Returns: Json };
      security_customer_timeline: {
        Args: { _limit?: number; _user_id: string };
        Returns: {
          detail: string;
          ip: string;
          kind: string;
          label: string;
          meta: Json;
          occurred_at: string;
        }[];
      };
      security_dashboard_widgets: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      security_global_search: { Args: { _q: string }; Returns: Json };
      security_ip_intelligence: { Args: { _ip: string }; Returns: Json };
      security_order_verification: {
        Args: { _order_id: string };
        Returns: Json;
      };
      show_limit: { Args: Record<PropertyKey, never>; Returns: number };
      show_trgm: { Args: { "": string }; Returns: string[] };
      staff_can_write_orders: { Args: { _user_id: string }; Returns: boolean };
      storage_usage_stats: {
        Args: Record<PropertyKey, never>;
        Returns: {
          bucket_id: string;
          bytes: number;
          files: number;
        }[];
      };
      support_agent_leaderboard: {
        Args: { _since?: string };
        Returns: {
          conversations_replied: number;
          email: string;
          handoffs_attended: number;
          last_reply_at: string;
          replies: number;
          staff_user_id: string;
        }[];
      };
      support_claim: {
        Args: { _conversation_id: string; _force?: boolean; _release?: boolean };
        Returns: Json;
      };
      support_classify: { Args: { _text: string }; Returns: string };
      support_queue: {
        Args: {
          _category?: string;
          _limit?: number;
          _mine?: boolean;
          _offset?: number;
          _q?: string;
          _status?: string;
        };
        Returns: {
          assigned_at: string;
          assigned_to: string;
          category: string;
          created_at: string;
          escalated_at: string;
          first_agent_at: string;
          first_agent_user_id: string;
          id: string;
          last_customer_at: string;
          last_message_preview: string;
          message_count: number;
          priority: number;
          session_id: string;
          status: string;
          title: string;
          updated_at: string;
          user_id: string;
        }[];
      };
      support_queue_stats: { Args: Record<PropertyKey, never>; Returns: Json };
      trending_searches: {
        Args: { _limit?: number; _since: string };
        Returns: {
          hits: number;
          query: string;
        }[];
      };
      unified_search: {
        Args: { _lim?: number; _q: string; _synonyms?: boolean };
        Returns: {
          compare_at_price_bdt: number;
          entity_id: string;
          entity_type: string;
          featured: boolean;
          image_url: string;
          matched_via: string;
          name: string;
          pinned: boolean;
          price_bdt: number;
          product_count: number;
          score: number;
          slug: string;
          subtitle: string;
        }[];
      };
    };
    Enums: {
      app_role: "admin" | "user" | "staff" | "manager" | "employee" | "viewer" | "owner";
      collection_v2_image_role: "cover" | "banner" | "thumbnail" | "og" | "gallery";
      collection_v2_rule_op: "AND" | "OR" | "NOT";
      collection_v2_sort_strategy:
        | "manual"
        | "newest"
        | "oldest"
        | "price_asc"
        | "price_desc"
        | "best_selling"
        | "trending"
        | "most_viewed"
        | "alpha_asc"
        | "alpha_desc";
      collection_v2_status: "draft" | "published" | "archived";
      customer_notification_category:
        | "orders"
        | "reviews"
        | "promotions"
        | "discounts"
        | "new_arrivals"
        | "announcements"
        | "account_security";
      delivery_area: "dhaka" | "outside";
      notification_category: "access" | "business" | "system";
      notification_channel: "in_app" | "push" | "email";
      notification_delivery_status: "pending" | "sent" | "delivered" | "failed" | "skipped";
      order_status: "pending" | "confirmed" | "shipped" | "delivered" | "cancelled";
      payment_status: "pending" | "verified" | "rejected" | "refunded";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user", "staff", "manager", "employee", "viewer", "owner"],
      collection_v2_image_role: ["cover", "banner", "thumbnail", "og", "gallery"],
      collection_v2_rule_op: ["AND", "OR", "NOT"],
      collection_v2_sort_strategy: [
        "manual",
        "newest",
        "oldest",
        "price_asc",
        "price_desc",
        "best_selling",
        "trending",
        "most_viewed",
        "alpha_asc",
        "alpha_desc",
      ],
      collection_v2_status: ["draft", "published", "archived"],
      customer_notification_category: [
        "orders",
        "reviews",
        "promotions",
        "discounts",
        "new_arrivals",
        "announcements",
        "account_security",
      ],
      delivery_area: ["dhaka", "outside"],
      notification_category: ["access", "business", "system"],
      notification_channel: ["in_app", "push", "email"],
      notification_delivery_status: ["pending", "sent", "delivered", "failed", "skipped"],
      order_status: ["pending", "confirmed", "shipped", "delivered", "cancelled"],
      payment_status: ["pending", "verified", "rejected", "refunded"],
    },
  },
} as const;
