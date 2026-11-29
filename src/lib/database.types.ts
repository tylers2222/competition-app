/**
 * The shape of the database the app can reach, in the form `supabase gen
 * types typescript` writes. It is kept by hand to match
 * supabase/migrations, and lists only the tables and functions the app
 * calls. With it the client returns typed rows, so backend.ts reads them
 * without casting.
 */
export type Database = {
  public: {
    Tables: {
      users: {
        Row: {
          id: string;
          first_name: string | null;
          last_name: string | null;
          photo_path: string | null;
          photo_step_done_at: string | null;
          healthkit_connected_at: string | null;
          timezone: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: {
          first_name?: string | null;
          last_name?: string | null;
          photo_path?: string | null;
          photo_step_done_at?: string | null;
          healthkit_connected_at?: string | null;
          timezone?: string | null;
        };
        Relationships: [];
      };
      user_profiles: {
        Row: {
          id: string;
          user_id: string;
          birth_year: number | null;
          sex: string | null;
          weight_kg: number | null;
          goal: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      open_invite: {
        Args: { p_code: string };
        Returns: {
          status: string;
          opening_id: string | null;
          crew_id: string | null;
          crew_name: string | null;
          inviter_first_name: string | null;
          member_count: number | null;
          game_starts_at: string | null;
          game_ends_at: string | null;
        }[];
      };
      my_invitations: {
        Args: Record<string, never>;
        Returns: {
          opening_id: string;
          crew_id: string;
          crew_name: string | null;
          inviter_first_name: string | null;
          member_count: number | null;
          game_starts_at: string | null;
          game_ends_at: string | null;
          opened_at: string;
        }[];
      };
      decline_invitation: {
        Args: { p_opening_id: string };
        Returns: string;
      };
      join_crew: {
        Args: {
          p_opening_id: string;
          p_birth_year: number | null;
          p_sex: string | null;
          p_weight_kg: number | null;
          p_goal: string | null;
        };
        Returns: { status: string; crew_id: string | null }[];
      };
      my_crews: {
        Args: Record<string, never>;
        Returns: {
          crew_id: string;
          crew_name: string;
          joined_at: string;
          game_starts_at: string | null;
          game_ends_at: string | null;
        }[];
      };
      crew_faces: {
        Args: { p_crew_id: string };
        Returns: {
          user_id: string;
          first_name: string | null;
          last_initial: string | null;
          photo_path: string | null;
          joined_at: string;
        }[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
