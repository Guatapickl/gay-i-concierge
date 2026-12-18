/**
 * Profile type reflects the 'profiles' table schema in Supabase.
 */
export type Profile = {
  id: string;
  name: string | null;
  email: string | null;
  interests: string[] | null;
  /** User's AI experience level */
  experienceLevel: 'none' | 'beginner' | 'intermediate' | 'advanced' | null;
  created_at: string;
};

/**
 * Event type reflects the 'events' table schema in Supabase.
 */
export type Event = {
  id: string;
  title: string;
  description: string | null;
  event_datetime: string;
  end_datetime?: string | null;
  /** Absent before the first move. Identifies one schedule, even after moving back. */
  schedule_id?: string;
  rescheduled_at?: string;
  source_poll_id?: string;
  location: string | null;
  /** Optional structured agenda as JSON (stored in DB as jsonb) */
  agenda?: AgendaItem[] | null;
  /** Post-meeting notes/recap (markdown). */
  notes?: string | null;
  /** Shared across all instances of a recurring meeting. Null for one-offs. */
  series_id?: string | null;
  /** RRULE-lite string e.g. "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU". Set on every instance for display. */
  recurrence_rule?: string | null;
  /** ISO timestamp; series stops generating after this. */
  recurrence_until?: string | null;
  created_at: string;
  updated_at?: string | null;
};

/**
 * Recurrence frequency presets we expose in the UI. Internally these compile
 * to RRULE-lite strings stored on `events.recurrence_rule`.
 */
export type RecurrenceFrequency = 'none' | 'weekly' | 'biweekly' | 'monthly';

export type RecurrenceConfig = {
  frequency: RecurrenceFrequency;
  /** Number of instances to generate up-front. */
  count: number;
};

/**
 * Agenda item structure for event agendas.
 */
export type AgendaItem = {
  time?: string | null; // e.g., "10:00 AM"
  title: string; // e.g., "Welcome & Introductions"
  speaker?: string | null;
  notes?: string | null; // optional details
  /** Source URL for a news story added from the feed; rendered as a link everywhere the agenda is shown. */
  link?: string | null;
  /** Id of the news item the story came from, stable across ingestion refreshes. */
  news_id?: string | null;
};
/**
 * RSVP type reflects the 'rsvps' table schema in Supabase.
 */
export type Rsvp = {
  id: string;
  profile_id: string;
  event_id: string;
  event_date?: string;
  /** The member's answer. Missing on rows written before answers existed, which means yes. */
  status?: 'yes' | 'maybe' | 'no';
  created_at: string;
  updated_at?: string | null;
};

/** A photo or screenshot on a post: a file in post-images/{author_user_id}/{post id}/. */
export type PostImage = {
  name: string;
  width: number | null;
  height: number | null;
};

/** 'link' shares an address made elsewhere (link_url); 'write' is written on the site. */
export type PostKind = 'link' | 'write';

/**
 * Show and tell post (member work, organizer announcement, or meeting recap).
 * Fields marked optional are missing on posts written before Show and tell.
 */
export type Post = {
  id: string;
  author_user_id: string;
  title: string | null;
  body: string;
  kind?: PostKind;
  link_url?: string | null;
  tools?: string[];
  wants_advice?: boolean;
  can_demo?: boolean;
  images?: PostImage[];
  event_id: string | null;
  is_announcement: boolean;
  is_pinned: boolean;
  /** Communication Hub channel id on posts written in the old Hub (general/models/events/papers/random). */
  channel?: string | null;
  created_at: string;
  updated_at: string;
};

export type ChatChannel = {
  id: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_archived: boolean;
  created_at: string;
};

/**
 * Official club-wide updates. Members can read these; admins author and manage them.
 */
export type Announcement = {
  id: string;
  author_user_id: string;
  title: string;
  body: string;
  created_at: string;
  updated_at: string;
};

/**
 * AI-summarized news item ingested by The Cortex sensorium.
 */
export type NewsItem = {
  id: string;
  title: string;
  summary: string;
  source_url: string;
  source_name: string | null;
  tag: string | null;
  tag_color: string | null;
  published_at: string | null;
  ingested_at: string;
  is_hot: boolean;
  relevance_score: number | null;
};

export type PostComment = {
  id: string;
  post_id: string;
  author_user_id: string;
  body: string;
  created_at: string;
};

export type PostReaction = {
  post_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
};

/**
 * Hydrated post with author profile + counts. Built client-side from joins.
 */
export type FeedPost = Post & {
  author_name: string | null;
  comment_count: number;
  /** Newest comment's time and author, for the "new replies" marker. */
  latest_comment_at?: string | null;
  latest_commenter_id?: string | null;
  reactions: { emoji: string; count: number; mine: boolean }[];
  event?: Pick<Event, 'id' | 'title' | 'event_datetime'> | null;
};

/**
 * Email reminder queue row.
 */
export type EmailReminder = {
  id: string;
  event_id: string | null;
  recipient_email: string;
  recipient_user_id: string | null;
  kind: 'event_reminder' | 'rsvp_confirmation' | 'agenda_published' | 'event_cancelled' | 'digest' | 'custom' | 'poll_invite' | 'poll_result' | 'meeting_reminder' | 'meeting_rescheduled' | 'date_picking_invite' | 'date_picking_reminder' | 'date_picking_meeting_end' | 'date_picking_results' | 'date_picking_booked';
  subject: string;
  body_html: string;
  body_text: string | null;
  send_at: string | null;
  sent_at: string | null;
  status: 'awaiting_club_sender' | 'awaiting_meeting' | 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | 'cancelled';
  error: string | null;
  attempts: number;
  created_at: string;
  /** Only the dedicated test-inbox scripts set this for synthetic cycles. */
  test_inbox?: boolean;
  /** Groups the rows of one organizer-sent blast (meeting_reminder). */
  batch_id?: string | null;
  /** The date picking cycle a date_picking_* row belongs to. */
  poll_id?: string | null;
};

/**
 * Resource library entries posted by signed-in users.
 */
export type Resource = {
  id: string;
  owner_user_id: string; // auth.users.id of the creator
  url: string;
  title: string;
  description: string | null;
  category: string | null; // simple single category
  tags: string[] | null; // optional tag list
  is_pinned: boolean; // admins can pin featured resources
  clicks: number; // future use: track clicks
  created_at: string;
  updated_at: string | null;
};

/**
 * Meeting date poll (ranked-choice vote on candidate dates).
 */
export type MeetingPoll = {
  /** Absent on the old ranked polls. `date_picking` is a month calendar cycle (lib/date-picking.ts). */
  kind?: 'date_picking';
  /** `YYYY-MM`, the month a date picking cycle or an automated poll is choosing a day in. */
  target_month?: string;
  source_event_id?: string | null;
  /** Historical override retained on older cycles. */
  deadline_from_opening_meeting?: boolean;
  deadline_event_id?: string | null;
  reminder_due_at?: string | null;
  reminder_needs_sync?: boolean;
  invites_queued_at?: string | null;
  meeting_end_queued_at?: string | null;
  auto_schedule?: boolean;
  result_status?: string;
  tie_option_ids?: string[];
  selected_option_id?: string | null;
  report_queued_at?: string | null;
  opened_at?: string;
  default_meeting_time?: string;
  default_meeting_location?: string;
  date_only?: boolean;
  id: string;
  title: string;
  description: string | null;
  status: 'open' | 'closed';
  created_by: string | null;
  event_id: string | null;
  closes_at: string | null;
  created_at: string;
  updated_at?: string | null;
};

export type MeetingPollOption = {
  date_only?: boolean;
  id: string;
  poll_id: string;
  option_datetime: string;
  label: string | null;
  sort_order: number;
};

export type MeetingPollVote = {
  id: string;
  poll_id: string;
  option_id: string;
  user_id: string;
  rank: number | null;
  available?: boolean;
  created_at: string;
};

/**
 * A topic a member wants on a meeting agenda.
 */
export type AgendaSuggestion = {
  id: string;
  event_id: string | null;
  user_id: string;
  author_name: string | null;
  title: string;
  notes: string | null;
  status: 'proposed' | 'accepted' | 'declined';
  created_at: string;
  /** Derived client-side */
  vote_count?: number;
  voted_by_me?: boolean;
};

export type MeetingPollBallot = {
  id: string;
  poll_id: string;
  user_id: string;
  available_option_ids: string[];
  unavailable_option_ids: string[];
  /**
   * Date picking ballots only: the days the member marked "I prefer this day".
   * Always a subset of `available_option_ids`. Absent on ranked ballots.
   */
  preferred_option_ids?: string[];
  created_at: string;
  updated_at: string;
};
