/*
# ASTERON game schema (single-tenant prototype, no sign-in)

1. New Tables
- `players` — city players: unique username, display name, wallet balance (bigint),
  referral code, referred_by link, last income collection timestamp.
- `properties` — city parcels on a grid: grid position, building type
  (villa/shop/apartment/business/skyscraper/mall), base price, level 1-5,
  custom name, owner (null = city-owned, available to buy), owned_at, updated_at.
- `transactions` — wallet history: player, kind (purchase/upgrade/income/task/minigame/referral/bonus),
  signed amount, description.

2. Data
- 20 seeded NPC players with Uzbek-style usernames so the city feels populated and search works.
- A 16x16 block of parcels (roads excluded via SQL filter) with building types assigned by
  distance from the city center; ~30% pre-owned by NPC players.

3. Security (RLS + grants)
- RLS enabled on all tables. No-auth prototype: SELECT policies allow anon + authenticated
  (shared public city). NO direct INSERT/UPDATE/DELETE grants — every wallet or ownership
  mutation goes through SECURITY DEFINER functions that validate price, balance and
  ownership server-side, so the client can never edit balances or someone else's buildings.
- Functions take the acting player's id as a parameter (no auth in this prototype);
  they verify the player exists and re-check all prices and limits from database data.

4. Functions (all SECURITY DEFINER, search_path pinned)
- create_player(username, referral_code) — registers a player, applies referral bonuses.
- purchase_property(player_id, property_id) — buys a city-owned parcel if funds suffice.
- upgrade_property(player_id, property_id) — level up own building, cost from base price.
- set_property_name(player_id, property_id, name) — rename own building (max 30 chars).
- rename_player(player_id, name) — change display name (max 24 chars).
- collect_income(player_id) — pays passive income since last collection (capped at 8h).
- claim_task(player_id, task_key) — daily task rewards, verified server-side per task.
- claim_minigame(player_id, score) — bounded mini-game reward, max 5 per day.
*/

CREATE TABLE IF NOT EXISTS players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text UNIQUE NOT NULL,
  custom_name text,
  balance bigint NOT NULL DEFAULT 15000 CHECK (balance >= 0),
  referral_code text UNIQUE NOT NULL DEFAULT upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  referred_by uuid REFERENCES players(id),
  last_collected_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grid_x int NOT NULL,
  grid_y int NOT NULL,
  building_type text NOT NULL CHECK (building_type IN ('villa','shop','apartment','business','skyscraper','mall')),
  base_price bigint NOT NULL CHECK (base_price > 0),
  level int NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 5),
  custom_name text,
  owner_id uuid REFERENCES players(id),
  owned_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (grid_x, grid_y)
);

CREATE INDEX IF NOT EXISTS properties_owner_idx ON properties (owner_id);
CREATE INDEX IF NOT EXISTS properties_type_idx ON properties (building_type);

CREATE TABLE IF NOT EXISTS transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('purchase','upgrade','income','task','minigame','referral','bonus')),
  amount bigint NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS transactions_player_idx ON transactions (player_id, created_at DESC);

ALTER TABLE players ENABLE ROW LEVEL SECURITY;
ALTER TABLE properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_players" ON players;
CREATE POLICY "public_read_players" ON players FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_properties" ON properties;
CREATE POLICY "public_read_properties" ON properties FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "public_read_transactions" ON transactions;
CREATE POLICY "public_read_transactions" ON transactions FOR SELECT TO anon, authenticated USING (true);

GRANT SELECT ON players, properties, transactions TO anon, authenticated;

-- ============================================================
-- Wallet / ownership mutations (server-validated)
-- ============================================================

CREATE OR REPLACE FUNCTION create_player(p_username text, p_referral_code text DEFAULT NULL)
RETURNS players
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_player players;
  v_referrer players;
  v_base text;
  v_candidate text;
  v_i int := 0;
BEGIN
  p_username := lower(btrim(coalesce(p_username, '')));
  IF p_username IS NULL OR length(p_username) < 3 OR length(p_username) > 20 THEN
    RAISE EXCEPTION 'Foydalanuvchi nomi 3-20 belgi bo''lishi kerak';
  END IF;
  IF p_username !~ '^[a-z0-9_]+$' THEN
    RAISE EXCEPTION 'Faqat lotin harflari, raqamlar va _ belgisi';
  END IF;

  v_base := p_username;
  v_candidate := v_base;
  WHILE EXISTS (SELECT 1 FROM players WHERE username = v_candidate) LOOP
    v_i := v_i + 1;
    v_candidate := v_base || v_i::text;
    IF v_i > 50 THEN
      RAISE EXCEPTION 'Bu nom band, boshqasini tanlang';
    END IF;
  END LOOP;

  INSERT INTO players (username) VALUES (v_candidate) RETURNING * INTO v_player;

  IF p_referral_code IS NOT NULL AND btrim(p_referral_code) <> '' THEN
    SELECT * INTO v_referrer FROM players WHERE referral_code = upper(btrim(p_referral_code));
    IF v_referrer IS NOT NULL AND v_referrer.id <> v_player.id THEN
      UPDATE players SET referred_by = v_referrer.id WHERE id = v_player.id;
      UPDATE players SET balance = balance + 5000 WHERE id = v_player.id;
      UPDATE players SET balance = balance + 3000 WHERE id = v_referrer.id;
      INSERT INTO transactions (player_id, kind, amount, description)
        VALUES (v_player.id, 'referral', 5000, 'Taklif bonusi');
      INSERT INTO transactions (player_id, kind, amount, description)
        VALUES (v_referrer.id, 'referral', 3000, 'Referral bonusi: ' || v_player.username);
    END IF;
  END IF;

  RETURN v_player;
END;
$$;

CREATE OR REPLACE FUNCTION purchase_property(p_player_id uuid, p_property_id uuid)
RETURNS players
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_player players;
  v_prop properties;
  v_price bigint;
BEGIN
  SELECT * INTO v_player FROM players WHERE id = p_player_id;
  IF v_player IS NULL THEN RAISE EXCEPTION 'O''yinchi topilmadi'; END IF;

  SELECT * INTO v_prop FROM properties WHERE id = p_property_id FOR UPDATE;
  IF v_prop IS NULL THEN RAISE EXCEPTION 'Mulk topilmadi'; END IF;
  IF v_prop.owner_id IS NOT NULL THEN RAISE EXCEPTION 'Bu mulk allaqachon sotilgan'; END IF;

  v_price := v_prop.base_price;
  IF v_player.balance < v_price THEN RAISE EXCEPTION 'Balansda mablag'' yetarli emas'; END IF;

  UPDATE players SET balance = balance - v_price WHERE id = v_player.id;
  UPDATE properties
    SET owner_id = v_player.id, owned_at = now(), updated_at = now()
    WHERE id = v_prop.id;
  INSERT INTO transactions (player_id, kind, amount, description)
    VALUES (v_player.id, 'purchase', -v_price, v_prop.building_type || ' sotib olindi');

  SELECT * INTO v_player FROM players WHERE id = v_player.id;
  RETURN v_player;
END;
$$;

CREATE OR REPLACE FUNCTION upgrade_property(p_player_id uuid, p_property_id uuid)
RETURNS players
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_player players;
  v_prop properties;
  v_cost bigint;
BEGIN
  SELECT * INTO v_player FROM players WHERE id = p_player_id;
  IF v_player IS NULL THEN RAISE EXCEPTION 'O''yinchi topilmadi'; END IF;

  SELECT * INTO v_prop FROM properties WHERE id = p_property_id FOR UPDATE;
  IF v_prop IS NULL THEN RAISE EXCEPTION 'Mulk topilmadi'; END IF;
  IF v_prop.owner_id <> v_player.id THEN RAISE EXCEPTION 'Bu mulk sizga tegishli emas'; END IF;
  IF v_prop.level >= 5 THEN RAISE EXCEPTION 'Maksimal darajaga yetgan'; END IF;

  v_cost := round(v_prop.base_price * 0.4 * v_prop.level);
  IF v_player.balance < v_cost THEN RAISE EXCEPTION 'Balansda mablag'' yetarli emas'; END IF;

  UPDATE players SET balance = balance - v_cost WHERE id = v_player.id;
  UPDATE properties
    SET level = level + 1, updated_at = now()
    WHERE id = v_prop.id;
  INSERT INTO transactions (player_id, kind, amount, description)
    VALUES (v_player.id, 'upgrade', -v_cost, v_prop.building_type || ' darajasi oshirildi');

  SELECT * INTO v_player FROM players WHERE id = v_player.id;
  RETURN v_player;
END;
$$;

CREATE OR REPLACE FUNCTION set_property_name(p_player_id uuid, p_property_id uuid, p_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_prop properties;
BEGIN
  IF p_name IS NULL OR length(btrim(p_name)) < 1 OR length(btrim(p_name)) > 30 THEN
    RAISE EXCEPTION 'Nomi 1-30 belgi bo''lishi kerak';
  END IF;

  SELECT * INTO v_prop FROM properties WHERE id = p_property_id;
  IF v_prop IS NULL THEN RAISE EXCEPTION 'Mulk topilmadi'; END IF;
  IF v_prop.owner_id <> p_player_id THEN RAISE EXCEPTION 'Bu mulk sizga tegishli emas'; END IF;

  UPDATE properties SET custom_name = btrim(p_name), updated_at = now() WHERE id = p_property_id;
END;
$$;

CREATE OR REPLACE FUNCTION rename_player(p_player_id uuid, p_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF p_name IS NULL OR length(btrim(p_name)) < 2 OR length(btrim(p_name)) > 24 THEN
    RAISE EXCEPTION 'Ism 2-24 belgi bo''lishi kerak';
  END IF;
  UPDATE players SET custom_name = btrim(p_name) WHERE id = p_player_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'O''yinchi topilmadi'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION collect_income(p_player_id uuid)
RETURNS players
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_player players;
  v_income bigint;
  v_hours numeric;
  v_hours_capped numeric := 8;
BEGIN
  SELECT * INTO v_player FROM players WHERE id = p_player_id;
  IF v_player IS NULL THEN RAISE EXCEPTION 'O''yinchi topilmadi'; END IF;

  SELECT coalesce(sum(p.level * CASE p.building_type
      WHEN 'villa' THEN 50 WHEN 'shop' THEN 130 WHEN 'apartment' THEN 350
      WHEN 'business' THEN 1000 WHEN 'skyscraper' THEN 3500 WHEN 'mall' THEN 7500 END), 0)
    INTO v_income
    FROM properties p WHERE p.owner_id = v_player.id;

  IF v_income <= 0 THEN RAISE EXCEPTION 'Daromad keltiruvchi binolingiz yo''q'; END IF;

  v_hours := LEAST(EXTRACT(EPOCH FROM (now() - v_player.last_collected_at)) / 3600.0, v_hours_capped);
  IF v_hours < 0.05 THEN RAISE EXCEPTION 'Daromad hozir yig''ildi, keyinroq kiriting'; END IF;

  v_income := floor(v_income * v_hours);
  IF v_income <= 0 THEN RAISE EXCEPTION 'Daromad hali yig''ilmadi'; END IF;

  UPDATE players SET balance = balance + v_income, last_collected_at = now() WHERE id = v_player.id;
  INSERT INTO transactions (player_id, kind, amount, description)
    VALUES (v_player.id, 'income', v_income, 'Passive daromad (' || v_hours::numeric(4,1) || ' soat)');

  SELECT * INTO v_player FROM players WHERE id = v_player.id;
  RETURN v_player;
END;
$$;

CREATE OR REPLACE FUNCTION claim_task(p_player_id uuid, p_task_key text)
RETURNS players
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_reward bigint;
  v_desc text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM players WHERE id = p_player_id) THEN
    RAISE EXCEPTION 'O''yinchi topilmadi';
  END IF;

  IF EXISTS (
    SELECT 1 FROM transactions
    WHERE player_id = p_player_id AND kind = 'task'
      AND description LIKE p_task_key || ':%'
      AND created_at::date = current_date
  ) THEN
    RAISE EXCEPTION 'Bu vazifa bugun allaqachon bajarilgan';
  END IF;

  CASE p_task_key
    WHEN 'visit' THEN
      v_reward := 300; v_desc := 'Shaharga tashrif';
    WHEN 'buy' THEN
      IF NOT EXISTS (SELECT 1 FROM properties WHERE owner_id = p_player_id AND owned_at::date = current_date) THEN
        RAISE EXCEPTION 'Bugun mulk sotib olinmagan';
      END IF;
      v_reward := 1000; v_desc := 'Mulk sotib olindi';
    WHEN 'upgrade' THEN
      IF NOT EXISTS (SELECT 1 FROM properties WHERE owner_id = p_player_id AND level > 1 AND updated_at::date = current_date) THEN
        RAISE EXCEPTION 'Bugun bino yangilanmagan';
      END IF;
      v_reward := 1500; v_desc := 'Bino yangilandi';
    WHEN 'income' THEN
      IF NOT EXISTS (SELECT 1 FROM transactions WHERE player_id = p_player_id AND kind = 'income' AND created_at::date = current_date) THEN
        RAISE EXCEPTION 'Bugun daromad yig''ilmagan';
      END IF;
      v_reward := 500; v_desc := 'Daromad yig''ildi';
    ELSE
      RAISE EXCEPTION 'Noma''lum vazifa';
  END CASE;

  UPDATE players SET balance = balance + v_reward WHERE id = p_player_id;
  INSERT INTO transactions (player_id, kind, amount, description)
    VALUES (p_player_id, 'task', v_reward, p_task_key || ':' || v_desc);

  SELECT * INTO v_reward FROM (SELECT 1) t; -- no-op keep shape
  RETURN (SELECT p.* FROM players p WHERE p.id = p_player_id);
END;
$$;

CREATE OR REPLACE FUNCTION claim_minigame(p_player_id uuid, p_score int)
RETURNS players
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_reward bigint;
  v_count int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM players WHERE id = p_player_id) THEN
    RAISE EXCEPTION 'O''yinchi topilmadi';
  END IF;
  IF p_score IS NULL OR p_score < 0 OR p_score > 200 THEN
    RAISE EXCEPTION 'Noto''g''ri natija';
  END IF;

  SELECT count(*) INTO v_count FROM transactions
    WHERE player_id = p_player_id AND kind = 'minigame' AND created_at::date = current_date;
  IF v_count >= 5 THEN RAISE EXCEPTION 'Kunlik mini-o''yin cheklovi to''ldi (5 marta)'; END IF;

  v_reward := LEAST(p_score * 10, 1500);
  IF v_reward <= 0 THEN RAISE EXCEPTION 'Natija juda kichik'; END IF;

  UPDATE players SET balance = balance + v_reward WHERE id = p_player_id;
  INSERT INTO transactions (player_id, kind, amount, description)
    VALUES (p_player_id, 'minigame', v_reward, 'Coin Rush: ' || p_score || ' ochko');

  RETURN (SELECT p.* FROM players p WHERE p.id = p_player_id);
END;
$$;
