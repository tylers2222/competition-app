/**
 * The shape of the database the app can reach, in the form `supabase gen
 * types typescript` writes. It is kept by hand to match
 * supabase/migrations, and lists only the tables and functions the app
 * calls. With it the client returns typed rows, so backend.ts reads them
 * without casting.
 *
 * The scoring functions of `build/contract.md` each return one `jsonb`
 * object, so their `Returns` are the shapes `scoring.ts` holds rather than a
 * loose `Json`. One contract, one set of types, read by both files.
 */
import type {
  AnswerRequestResult,
  AskChallengeResult,
  AskRequestResult,
  CastVoteResult,
  ChallengePreview,
  ChallengeView,
  DailyTotal,
  DebtView,
  GameBoard,
  GameResult,
  LogTaskResult,
  MemberGame,
  MyDay,
  MyItemDetail,
  MyMultipliers,
  MyProfileView,
  PastGames,
  PotChoiceResult,
  PotChoiceView,
  RequestOptions,
  RequestPreview,
  ScoringConfig,
  ShownData,
  SubmitTotalsResult,
  TaskProof,
  TaskResult,
  WhatWaits,
  WriteStatus,
} from './scoring';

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

      // ---- home slice 1 (build/contract.md). One jsonb object each.

      submit_daily_totals: {
        Args: { p_rows: DailyTotal[] };
        Returns: SubmitTotalsResult;
      };
      log_task: {
        Args: {
          p_item: string;
          p_kind: string;
          p_description: string | null;
          p_target: number | null;
          p_actual: number | null;
          p_unit: string | null;
          p_minutes: number | null;
          p_proof: TaskProof[];
          p_game_id: string;
          p_request_id: string;
        };
        Returns: LogTaskResult;
      };
      scoring_config: {
        Args: { p_game_id: string };
        Returns: ScoringConfig;
      };
      game_board: {
        Args: { p_crew_id: string };
        Returns: GameBoard;
      };
      my_day: {
        Args: { p_game_id: string; p_local_date: string };
        Returns: MyDay;
      };
      my_item_detail: {
        Args: { p_game_id: string; p_item: string; p_local_date: string };
        Returns: MyItemDetail;
      };
      my_multipliers: {
        Args: { p_game_id: string };
        Returns: MyMultipliers;
      };
      task_result: {
        Args: { p_task_id: string };
        Returns: TaskResult;
      };
      member_game: {
        Args: { p_game_id: string; p_user_id: string };
        Returns: MemberGame;
      };

      // ---- home slice 2. One jsonb object each, as above.

      ask_challenge: {
        Args: { p_scored_item_id: string };
        Returns: AskChallengeResult;
      };
      cast_challenge_vote: {
        Args: { p_challenge_id: string; p_vote: string };
        Returns: CastVoteResult;
      };
      send_challenge_proof: {
        Args: {
          p_challenge_id: string;
          p_photo_path: string | null;
          p_body: string | null;
        };
        Returns: CastVoteResult;
      };
      mark_challenge_result_seen: {
        Args: { p_challenge_id: string };
        Returns: WriteStatus;
      };
      ask_data_request: {
        Args: {
          p_game_id: string;
          p_owner_user_id: string;
          p_item: string;
          p_period: string;
        };
        Returns: AskRequestResult;
      };
      answer_data_request: {
        Args: { p_request_id: string; p_answer: string };
        Returns: AnswerRequestResult;
      };
      mark_game_result_seen: {
        Args: { p_game_id: string };
        Returns: WriteStatus;
      };
      set_pot_choice: {
        Args: { p_game_id: string; p_in_pot: boolean };
        Returns: PotChoiceResult;
      };
      mark_pot_choice_seen: {
        Args: { p_game_id: string };
        Returns: WriteStatus;
      };
      mark_debt_paid: {
        Args: { p_debt_id: string };
        Returns: WriteStatus;
      };
      confirm_debt: {
        Args: { p_debt_id: string };
        Returns: WriteStatus;
      };
      set_my_profile: {
        Args: { p_goal: string | null; p_weight_kg: number | null };
        Returns: WriteStatus;
      };
      what_waits: {
        Args: { p_game_id: string };
        Returns: WhatWaits;
      };
      challenge_preview: {
        Args: { p_scored_item_id: string };
        Returns: ChallengePreview;
      };
      challenge_view: {
        Args: { p_challenge_id: string };
        Returns: ChallengeView;
      };
      request_options: {
        Args: { p_game_id: string; p_owner_user_id: string };
        Returns: RequestOptions;
      };
      request_preview: {
        Args: { p_request_id: string };
        Returns: RequestPreview;
      };
      shown_data: {
        Args: { p_request_id: string };
        Returns: ShownData;
      };
      game_result: {
        Args: { p_game_id: string };
        Returns: GameResult;
      };
      debt_view: {
        Args: { p_debt_id: string };
        Returns: DebtView;
      };
      pot_choice_view: {
        Args: { p_game_id: string };
        Returns: PotChoiceView;
      };
      my_profile_view: {
        Args: { p_crew_id: string };
        Returns: MyProfileView;
      };
      past_games: {
        Args: { p_crew_id: string };
        Returns: PastGames;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
