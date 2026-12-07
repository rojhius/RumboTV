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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      admin_enrollment: {
        Row: {
          email: string
          id: boolean
        }
        ComputedFields: never
        Insert: {
          email: string
          id?: boolean
        }
        Update: {
          email?: string
          id?: boolean
        }
        Relationships: []
      }
      channels: {
        Row: {
          categories: string[]
          country: string
          featured: boolean
          hidden: boolean
          id: string
          languages: string[]
          logo: string | null
          name: string
          rank: number
          report_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          categories?: string[]
          country: string
          featured?: boolean
          hidden?: boolean
          id: string
          languages?: string[]
          logo?: string | null
          name: string
          rank?: number
          report_count?: number
          updated_at?: string
        }
        Update: {
          categories?: string[]
          country?: string
          featured?: boolean
          hidden?: boolean
          id?: string
          languages?: string[]
          logo?: string | null
          name?: string
          rank?: number
          report_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      countries: {
        Row: {
          code: string
          continent: string
          flag: string
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          continent?: string
          flag?: string
          name: string
        }
        Update: {
          code?: string
          continent?: string
          flag?: string
          name?: string
        }
        Relationships: []
      }
      episodes: {
        Row: {
          id: string
          number: number
          season: number
          series_id: string
          title: string
          video_url: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          number?: number
          season?: number
          series_id: string
          title: string
          video_url: string
        }
        Update: {
          id?: string
          number?: number
          season?: number
          series_id?: string
          title?: string
          video_url?: string
        }
        Relationships: [
          {
            foreignKeyName: "episodes_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "vod_items"
            referencedColumns: ["id"]
          },
        ]
      }
      import_queue: {
        Row: {
          created_at: string
          id: string
          identifier: string
          kind: string
          payload: NonNullable<Json>
          reason: string
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          identifier: string
          kind?: string
          payload?: NonNullable<Json>
          reason?: string
          status?: string
          title: string
        }
        Update: {
          created_at?: string
          id?: string
          identifier?: string
          kind?: string
          payload?: NonNullable<Json>
          reason?: string
          status?: string
          title?: string
        }
        Relationships: []
      }
      languages: {
        Row: {
          code: string
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          name: string
        }
        Update: {
          code?: string
          name?: string
        }
        Relationships: []
      }
      sources: {
        Row: {
          country: string | null
          enabled: boolean
          error_count: number
          id: string
          item_count: number
          language: string | null
          last_updated: string | null
          name: string
          note: string
          type: string
          url: string
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          enabled?: boolean
          error_count?: number
          id?: string
          item_count?: number
          language?: string | null
          last_updated?: string | null
          name: string
          note?: string
          type?: string
          url: string
        }
        Update: {
          country?: string | null
          enabled?: boolean
          error_count?: number
          id?: string
          item_count?: number
          language?: string | null
          last_updated?: string | null
          name?: string
          note?: string
          type?: string
          url?: string
        }
        Relationships: []
      }
      stream_reports: {
        Row: {
          channel_id: string
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          id?: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stream_reports_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id"]
          },
        ]
      }
      streams: {
        Row: {
          channel_id: string
          id: string
          priority: number
          quality: string
          source: string
          url: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          id?: string
          priority?: number
          quality?: string
          source?: string
          url: string
        }
        Update: {
          channel_id?: string
          id?: string
          priority?: number
          quality?: string
          source?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "streams_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "channels"
            referencedColumns: ["id"]
          },
        ]
      }
      subtitles: {
        Row: {
          episode_id: string | null
          id: string
          label: string
          language: string
          url: string
          vod_id: string
        }
        ComputedFields: never
        Insert: {
          episode_id?: string | null
          id?: string
          label?: string
          language?: string
          url: string
          vod_id: string
        }
        Update: {
          episode_id?: string | null
          id?: string
          label?: string
          language?: string
          url?: string
          vod_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subtitles_episode_id_fkey"
            columns: ["episode_id"]
            isOneToOne: false
            referencedRelation: "episodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subtitles_vod_id_fkey"
            columns: ["vod_id"]
            isOneToOne: false
            referencedRelation: "vod_items"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      visitor_libraries: {
        Row: {
          favorites: string[]
          history: NonNullable<Json>
          theme: string
          token_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          favorites?: string[]
          history?: NonNullable<Json>
          theme?: string
          token_hash: string
          updated_at?: string
        }
        Update: {
          favorites?: string[]
          history?: NonNullable<Json>
          theme?: string
          token_hash?: string
          updated_at?: string
        }
        Relationships: []
      }
      vod_items: {
        Row: {
          audio: string
          author: string
          category: string
          created_at: string
          description: string
          id: string
          identifier: string | null
          kind: string
          license: string
          poster: string | null
          source: string
          status: string
          title: string
          video_url: string | null
          year: number | null
        }
        ComputedFields: never
        Insert: {
          audio?: string
          author?: string
          category?: string
          created_at?: string
          description?: string
          id?: string
          identifier?: string | null
          kind?: string
          license: string
          poster?: string | null
          source?: string
          status?: string
          title: string
          video_url?: string | null
          year?: number | null
        }
        Update: {
          audio?: string
          author?: string
          category?: string
          created_at?: string
          description?: string
          id?: string
          identifier?: string | null
          kind?: string
          license?: string
          poster?: string | null
          source?: string
          status?: string
          title?: string
          video_url?: string | null
          year?: number | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      catalog_facets: { Args: { selected_country?: string }; Returns: Json }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin"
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
      app_role: ["admin"],
    },
  },
} as const
