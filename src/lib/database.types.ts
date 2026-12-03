/**
 * The shape of the database, in the form `supabase gen types typescript`
 * writes. It is kept by hand to match supabase/migrations. It lists the
 * functions the app calls, the two tables the app reaches, and the two target
 * rule tables, which the app cannot reach at all: they are here so that the
 * owner script that loads the evidence-based targets and the tests that read
 * them back are typed against one place. With it the client returns typed
 * rows, so backend.ts reads them without casting.
 *
 * The scoring functions of `build/contract.md` each return one `jsonb`
 * object, so their `Returns` are the shapes `scoring.ts` holds rather than a
 * loose `Json`. One contract, one set of types, read by both files.
 */
import type { SetupView } from './game-setup';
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

      /**
       * The PubMed synthesis as versioned rules
       * (supabase/migrations/20261130120000_home_scoring.sql, and the
       * evidence columns of 20261130140000_target_evidence.sql).
       *
       * The app holds no privilege on this table and no row rule lets it
       * read one: targets reach a screen only through the read functions
       * below. The Insert and Update shapes are what the owner script and
       * the load migration write with the service key.
       *
       * `target = target_base + target_per_kg * weight_kg`, rounded to
       * `round_to`. `range_low` and `range_high` are what the evidence
       * gives and nothing scores off them. `citations` is superseded by
       * target_rule_citations and kept for version 1's sample rows.
       */
      target_rules: {
        Row: {
          id: string;
          scoring_version: number;
          scoring_item_id: string;
          sex: string;
          goal: string;
          target_base: number;
          target_per_kg: number;
          target_max_base: number | null;
          target_max_per_kg: number;
          safe_min_base: number | null;
          safe_min_per_kg: number;
          safe_max_base: number | null;
          safe_max_per_kg: number;
          round_to: number;
          evidence: string | null;
          citations: string | null;
          approved_at: string | null;
          approved_by_user_id: string | null;
          created_at: string;
          updated_at: string;
          age_min: number;
          age_max: number | null;
          period: string;
          evidence_strength: string | null;
          range_low: number | null;
          range_high: number | null;
          status: string;
        };
        Insert: {
          id?: string;
          scoring_version: number;
          scoring_item_id: string;
          sex?: string;
          goal?: string;
          target_base?: number;
          target_per_kg?: number;
          target_max_base?: number | null;
          target_max_per_kg?: number;
          safe_min_base?: number | null;
          safe_min_per_kg?: number;
          safe_max_base?: number | null;
          safe_max_per_kg?: number;
          round_to?: number;
          evidence?: string | null;
          citations?: string | null;
          approved_at?: string | null;
          approved_by_user_id?: string | null;
          created_at?: string;
          updated_at?: string;
          age_min?: number;
          age_max?: number | null;
          period?: string;
          evidence_strength?: string | null;
          range_low?: number | null;
          range_high?: number | null;
          status?: string;
        };
        Update: {
          id?: string;
          scoring_version?: number;
          scoring_item_id?: string;
          sex?: string;
          goal?: string;
          target_base?: number;
          target_per_kg?: number;
          target_max_base?: number | null;
          target_max_per_kg?: number;
          safe_min_base?: number | null;
          safe_min_per_kg?: number;
          safe_max_base?: number | null;
          safe_max_per_kg?: number;
          round_to?: number;
          evidence?: string | null;
          citations?: string | null;
          approved_at?: string | null;
          approved_by_user_id?: string | null;
          created_at?: string;
          updated_at?: string;
          age_min?: number;
          age_max?: number | null;
          period?: string;
          evidence_strength?: string | null;
          range_low?: number | null;
          range_high?: number | null;
          status?: string;
        };
        Relationships: [];
      };

      /**
       * One row per study behind a rule
       * (20261130140000_target_evidence.sql). Closed to the app for the
       * same reason target_rules is.
       *
       * A row carries a `pmid` or a `url` and may carry both. `sample_size`
       * is null when the paper does not say, never 0. `numbers_from` says
       * whether the numbers came from the abstract or the full text.
       */
      target_rule_citations: {
        Row: {
          id: string;
          target_rule_id: string;
          pmid: string | null;
          url: string | null;
          first_author: string;
          year: number;
          title: string;
          study_type: string;
          sample_size: number | null;
          outcome: string;
          finding: string;
          numbers_from: string;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          target_rule_id: string;
          pmid?: string | null;
          url?: string | null;
          first_author: string;
          year: number;
          title: string;
          study_type: string;
          sample_size?: number | null;
          outcome: string;
          finding: string;
          numbers_from: string;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          target_rule_id?: string;
          pmid?: string | null;
          url?: string | null;
          first_author?: string;
          year?: number;
          title?: string;
          study_type?: string;
          sample_size?: number | null;
          outcome?: string;
          finding?: string;
          numbers_from?: string;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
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

      // ---- game setup (supabase/migrations/20261203120000_game_setup.sql).
      // The writes return a status row, as the first-run writes do; the one
      // reader returns a jsonb object, as the home readers do.

      create_crew: {
        Args: {
          p_name: string;
          p_birth_year: number | null;
          p_sex: string | null;
          p_weight_kg: number | null;
          p_goal: string | null;
        };
        Returns: {
          status: string;
          crew_id: string | null;
          invite_code: string | null;
        }[];
      };
      set_up_game: {
        Args: {
          p_crew_id: string;
          p_first_day: string;
          p_last_day: string;
          p_buy_in_cents: number;
          p_currency: string;
          p_repeats: boolean;
          p_time_zone: string;
        };
        Returns: { status: string; game_id: string | null }[];
      };
      cancel_game: {
        Args: { p_game_id: string };
        Returns: string;
      };
      set_game_repeats: {
        Args: { p_game_id: string; p_repeats: boolean };
        Returns: string;
      };
      replace_crew_invite: {
        Args: { p_crew_id: string };
        Returns: { status: string; code: string | null }[];
      };
      setup_view: {
        Args: { p_crew_id: string };
        Returns: SetupView;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
