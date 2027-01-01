-- ============================================================================
-- NOX – نوكس ⚡ | PostgreSQL Initial Schema Migration (001_initial_schema.sql)
-- ============================================================================
-- Preparation schema for external PostgreSQL deployment (Cloud SQL / Neon / RDS / Supabase).
-- Note: Local/Firebase preview currently runs on Firestore + Express in-memory engines.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Core Identity & Accounts
CREATE TABLE IF NOT EXISTS users (
  uid VARCHAR(128) PRIMARY KEY,
  nox_id VARCHAR(24) NOT NULL UNIQUE,
  username VARCHAR(40) NOT NULL UNIQUE,
  display_name VARCHAR(80) NOT NULL,
  email VARCHAR(255) UNIQUE,
  phone_e164 VARCHAR(32) UNIQUE,
  phone_sha256 CHAR(64),
  password_hash TEXT,
  birth_date DATE NOT NULL,
  gender VARCHAR(10) NOT NULL CHECK (gender IN ('male', 'female')),
  allow_phone_search BOOLEAN NOT NULL DEFAULT FALSE,
  show_gender BOOLEAN NOT NULL DEFAULT FALSE,
  nox_id_last_changed_at TIMESTAMPTZ,
  bio VARCHAR(300) NOT NULL DEFAULT '',
  avatar_url TEXT,
  cover_url TEXT,
  level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_banned BOOLEAN NOT NULL DEFAULT FALSE,
  role VARCHAR(32) NOT NULL DEFAULT 'user',
  followers_count INTEGER NOT NULL DEFAULT 0,
  following_count INTEGER NOT NULL DEFAULT 0,
  friends_count INTEGER NOT NULL DEFAULT 0,
  gifts_received_count INTEGER NOT NULL DEFAULT 0,
  gifts_sent_count INTEGER NOT NULL DEFAULT 0,
  privacy_comments VARCHAR(16) NOT NULL DEFAULT 'everyone',
  privacy_messages VARCHAR(16) NOT NULL DEFAULT 'everyone',
  privacy_gifts VARCHAR(16) NOT NULL DEFAULT 'public',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_nox_id_lower ON users (LOWER(nox_id));
CREATE INDEX IF NOT EXISTS idx_users_phone_sha256 ON users (phone_sha256) WHERE allow_phone_search = TRUE;

-- 2. Auth Sessions (Multi-device Management & Revocation)
CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  user_agent VARCHAR(255),
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_uid ON user_sessions (uid);

-- 3. Social Graph: Friend Requests, Follows & Blocks
CREATE TABLE IF NOT EXISTS friend_requests (
  id VARCHAR(64) PRIMARY KEY,
  sender_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  target_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sender_uid, target_uid)
);

CREATE TABLE IF NOT EXISTS follows (
  follower_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  following_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (follower_uid, following_uid),
  CHECK (follower_uid <> following_uid)
);

CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  blocked_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_uid, blocked_uid)
);

-- 4. Posts, Comments & Daily Stories
CREATE TABLE IF NOT EXISTS posts (
  id VARCHAR(64) PRIMARY KEY,
  author_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  module VARCHAR(16) NOT NULL CHECK (module IN ('home', 'posts')),
  content TEXT NOT NULL,
  media_url TEXT,
  media_type VARCHAR(16) NOT NULL DEFAULT 'none' CHECK (media_type IN ('none', 'image', 'video')),
  hashtags TEXT[] NOT NULL DEFAULT '{}',
  visibility VARCHAR(16) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'friends', 'private')),
  quote_post_id VARCHAR(64) REFERENCES posts(id) ON DELETE SET NULL,
  likes_count INTEGER NOT NULL DEFAULT 0,
  comments_count INTEGER NOT NULL DEFAULT 0,
  shares_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_posts_module_created ON posts (module, created_at DESC);

CREATE TABLE IF NOT EXISTS post_comments (
  id VARCHAR(64) PRIMARY KEY,
  post_id VARCHAR(64) NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  content VARCHAR(1000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stories (
  id VARCHAR(64) PRIMARY KEY,
  author_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('text', 'image', 'video')),
  text_body VARCHAR(600),
  bg_style VARCHAR(24),
  media_url TEXT,
  visibility VARCHAR(16) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'friends')),
  views_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories (expires_at DESC);

-- 5. Short Videos (NOX VIDEOS / TikTok-style Reels)
CREATE TABLE IF NOT EXISTS videos (
  id VARCHAR(64) PRIMARY KEY,
  author_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  title VARCHAR(180) NOT NULL,
  description VARCHAR(1000) NOT NULL DEFAULT '',
  video_url TEXT,
  poster_url TEXT,
  sound_title VARCHAR(180),
  hashtags TEXT[] NOT NULL DEFAULT '{}',
  visibility VARCHAR(16) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'friends', 'private')),
  duration_sec INTEGER NOT NULL DEFAULT 0,
  likes_count INTEGER NOT NULL DEFAULT 0,
  comments_count INTEGER NOT NULL DEFAULT 0,
  views_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_videos_created ON videos (created_at DESC);

-- 6. Unified Real-Time Messaging & Call Logs (NOX CHAT)
CREATE TABLE IF NOT EXISTS conversations (
  id VARCHAR(64) PRIMARY KEY,
  type VARCHAR(16) NOT NULL CHECK (type IN ('direct', 'group')),
  title VARCHAR(120) NOT NULL,
  created_by VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  last_message VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conv_id VARCHAR(64) NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conv_id, uid)
);

CREATE TABLE IF NOT EXISTS messages (
  id VARCHAR(64) PRIMARY KEY,
  conv_id VARCHAR(64) NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  kind VARCHAR(24) NOT NULL CHECK (kind IN ('text', 'image', 'audio', 'video_link', 'post_share', 'gift')),
  content TEXT NOT NULL,
  attachment_url TEXT,
  reply_to_id VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages (conv_id, created_at ASC);

CREATE TABLE IF NOT EXISTS chat_calls (
  id VARCHAR(64) PRIMARY KEY,
  conv_id VARCHAR(64) NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  caller_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  call_type VARCHAR(16) NOT NULL CHECK (call_type IN ('audio', 'video', 'group')),
  channel_name VARCHAR(128) NOT NULL,
  agora_project_id VARCHAR(64),
  status VARCHAR(16) NOT NULL CHECK (status IN ('ringing', 'active', 'rejected', 'ended')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

-- 7. NOX LIVE & Agora Pool Registry
CREATE TABLE IF NOT EXISTS agora_projects (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  app_id VARCHAR(64) NOT NULL,
  app_certificate_env_key VARCHAR(64),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  healthy BOOLEAN NOT NULL DEFAULT TRUE,
  weight INTEGER NOT NULL DEFAULT 5 CHECK (weight BETWEEN 1 AND 100),
  max_concurrent INTEGER NOT NULL DEFAULT 200,
  region VARCHAR(32) NOT NULL DEFAULT 'eu-west',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS live_sessions (
  id VARCHAR(64) PRIMARY KEY,
  host_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  title VARCHAR(160) NOT NULL,
  mode VARCHAR(16) NOT NULL CHECK (mode IN ('solo', 'group')),
  status VARCHAR(16) NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'ended')),
  channel_name VARCHAR(128) NOT NULL UNIQUE,
  agora_project_id VARCHAR(64) REFERENCES agora_projects(id),
  viewer_count INTEGER NOT NULL DEFAULT 1,
  total_gifts_nxc INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

-- 8. NOX KISS Bottle Spin Rooms (Admin-created, up to 10 players/room)
CREATE TABLE IF NOT EXISTS kiss_rooms (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(80) NOT NULL,
  game_type VARCHAR(24) NOT NULL DEFAULT 'bottle_spin' CHECK (game_type = 'bottle_spin'),
  visibility VARCHAR(16) NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private', 'invite', 'host')),
  invite_code VARCHAR(16),
  host_uid VARCHAR(128) NOT NULL,
  background_preset VARCHAR(32) NOT NULL DEFAULT 'party_carnival',
  background_url TEXT,
  max_players INTEGER NOT NULL DEFAULT 10 CHECK (max_players BETWEEN 2 AND 10),
  round_number INTEGER NOT NULL DEFAULT 1,
  kiss_count INTEGER NOT NULL DEFAULT 0,
  pass_count INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'ended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. NXC Wallet, Immutable Ledger, Catalogs & Orange Cash Recharge Requests
CREATE TABLE IF NOT EXISTS wallets (
  uid VARCHAR(128) PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE,
  balance_nxc BIGINT NOT NULL DEFAULT 100 CHECK (balance_nxc >= 0),
  total_earned_nxc BIGINT NOT NULL DEFAULT 100 CHECK (total_earned_nxc >= 0),
  total_spent_nxc BIGINT NOT NULL DEFAULT 0 CHECK (total_spent_nxc >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id VARCHAR(64) PRIMARY KEY,
  uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  counterparty_uid VARCHAR(128),
  type VARCHAR(24) NOT NULL CHECK (type IN ('welcome_bonus', 'recharge', 'gift_send', 'gift_receive', 'game_reward', 'admin_adjust')),
  amount_nxc BIGINT NOT NULL CHECK (amount_nxc > 0),
  direction VARCHAR(10) NOT NULL CHECK (direction IN ('credit', 'debit')),
  reference_id VARCHAR(128),
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  note VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_tx_uid ON wallet_transactions (uid, created_at DESC);

CREATE TABLE IF NOT EXISTS gift_catalog (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  icon_key VARCHAR(32) NOT NULL,
  price_nxc INTEGER NOT NULL CHECK (price_nxc > 0),
  xp_value INTEGER NOT NULL DEFAULT 0,
  effect_style VARCHAR(32) NOT NULL DEFAULT 'gold_spark',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS nxc_packages (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(80) NOT NULL,
  amount_nxc INTEGER NOT NULL CHECK (amount_nxc > 0),
  bonus_nxc INTEGER NOT NULL DEFAULT 0 CHECK (bonus_nxc >= 0),
  price_egp NUMERIC(10, 2) NOT NULL CHECK (price_egp > 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recharge_requests (
  id VARCHAR(64) PRIMARY KEY,
  uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  amount_nxc INTEGER NOT NULL CHECK (amount_nxc > 0),
  amount_egp NUMERIC(10, 2) NOT NULL CHECK (amount_egp > 0),
  sender_phone VARCHAR(32) NOT NULL,
  transfer_reference VARCHAR(120) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by VARCHAR(128),
  review_note VARCHAR(300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

-- 10. Notifications, Moderation Reports, Audit Logs & Global Settings
CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR(64) PRIMARY KEY,
  recipient_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  actor_uid VARCHAR(128),
  type VARCHAR(24) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(500) NOT NULL,
  target_module VARCHAR(24),
  target_id VARCHAR(128),
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS moderation_reports (
  id VARCHAR(64) PRIMARY KEY,
  reporter_uid VARCHAR(128) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  target_type VARCHAR(24) NOT NULL CHECK (target_type IN ('user', 'post', 'video', 'live', 'game', 'message')),
  target_id VARCHAR(128) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolved_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  admin_uid VARCHAR(128) NOT NULL,
  admin_email VARCHAR(255),
  action VARCHAR(120) NOT NULL,
  target_type VARCHAR(64),
  target_id VARCHAR(128),
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_settings (
  id VARCHAR(32) PRIMARY KEY DEFAULT 'global',
  orange_cash_number VARCHAR(32) NOT NULL DEFAULT '01200000000',
  orange_cash_instructions TEXT,
  live_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  games_max_rooms INTEGER NOT NULL DEFAULT 100,
  games_max_players_per_room INTEGER NOT NULL DEFAULT 10,
  updated_by VARCHAR(128),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
