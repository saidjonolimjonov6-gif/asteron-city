/*
# Expand ASTERON into a megacity (new districts on a 48x48 grid) — retry

1. Plain-English summary
- The city grows from the old 16x16 "old town" into a full 48x48 megacity:
  a grand gold avenue at x=16 and y=16, new districts beyond it with streets
  every 4 tiles, a central park with three pocket parks, a CBD full of
  skyscrapers and business centers, northern midtown apartments, eastern
  shopping districts with malls, and southern villa suburbs.
- First attempt rolled back: `level` has no default and was set to NULL for
  unowned parcels. Fixed with COALESCE(level, 1).

2. Layout rules (must match the frontend renderer exactly)
- Roads: x=16 or y=16 (grand avenue); inside the old town (<=15): x or y in (4,12);
  new area (>=17): (coord - 18) % 4 = 0.
- Parks: central park tiles 19-21 x 19-21; pockets (27-28 x 39-40),
  (35-36 x 27-28), (43-44 x 19-20). No property rows on parks/roads.

3. New rows
- ~1200 new `properties` rows (existing 196 rows and all ownership untouched).
- Type by district: CBD (17-31 x 17-31) -> mall at (24,24), skyscrapers near the
  center, business centers, some apartments; south (y>=32) villas and shops;
  east (x>=32) shops, apartments, a few malls; north (y<=15) business/apartments;
  west strip (x<=15) shops/apartments.
- base_price scaled by district centrality; ~1 in 8 parcels pre-owned by the
  existing 20 NPC players (level 1-2, owned_at backdated 30 days).
- A few landmark custom names (Galaxy Mall, Asteron Tower, Markaziy Plaza, ...).

4. Security
- No changes: existing RLS SELECT policies and grants already cover new rows.
*/

WITH g AS (
  SELECT
    a.gx,
    b.gy,
    (a.gx = 16 OR b.gy = 16
     OR (a.gx <= 15 AND b.gy <= 15 AND (a.gx IN (4, 12) OR b.gy IN (4, 12)))
     OR (a.gx >= 17 AND (a.gx - 18) % 4 = 0)
     OR (b.gy >= 17 AND (b.gy - 18) % 4 = 0)) AS road,
    ((a.gx BETWEEN 19 AND 21 AND b.gy BETWEEN 19 AND 21)
     OR (a.gx BETWEEN 27 AND 28 AND b.gy BETWEEN 39 AND 40)
     OR (a.gx BETWEEN 35 AND 36 AND b.gy BETWEEN 27 AND 28)
     OR (a.gx BETWEEN 43 AND 44 AND b.gy BETWEEN 19 AND 20)) AS park
  FROM generate_series(0, 47) AS a(gx)
  CROSS JOIN generate_series(0, 47) AS b(gy)
),
tiles AS (
  SELECT g.gx, g.gy
  FROM g
  WHERE NOT g.road
    AND NOT g.park
    AND NOT EXISTS (SELECT 1 FROM properties p WHERE p.grid_x = g.gx AND p.grid_y = g.gy)
),
typed AS (
  SELECT
    gx,
    gy,
    CASE
      WHEN gx BETWEEN 17 AND 31 AND gy BETWEEN 17 AND 31 THEN
        CASE
          WHEN gx = 24 AND gy = 24 THEN 'mall'
          WHEN abs(gx - 24) + abs(gy - 24) <= 3 THEN 'skyscraper'
          WHEN (gx * 3 + gy * 5) % 7 = 0 THEN 'apartment'
          ELSE 'business'
        END
      WHEN gy >= 32 THEN
        CASE WHEN (gx * 3 + gy) % 5 < 3 THEN 'villa' ELSE 'shop' END
      WHEN gx >= 32 THEN
        CASE
          WHEN gx % 9 = 6 AND gy % 7 = 3 THEN 'mall'
          WHEN (gx + gy) % 3 = 0 THEN 'apartment'
          ELSE 'shop'
        END
      WHEN gy <= 15 THEN
        CASE WHEN (gx * 5 + gy * 3) % 4 = 0 THEN 'business' ELSE 'apartment' END
      WHEN gx <= 15 THEN
        CASE WHEN (gx + gy) % 2 = 0 THEN 'shop' ELSE 'apartment' END
      ELSE 'apartment'
    END AS btype
  FROM tiles
)
INSERT INTO properties (grid_x, grid_y, building_type, base_price, custom_name, owner_id, level, owned_at)
SELECT
  t.gx,
  t.gy,
  t.btype,
  CASE t.btype
    WHEN 'mall' THEN 200000 + ((t.gx * 13 + t.gy * 7) % 5) * 9000
    WHEN 'skyscraper' THEN GREATEST(170000 - (abs(t.gx - 24) + abs(t.gy - 24)) * 9000, 95000)
    WHEN 'business' THEN 52000 + (abs(t.gx - 24) + abs(t.gy - 24)) * 1100
    WHEN 'apartment' THEN 24000 + ((t.gx * 7 + t.gy * 11) % 6) * 2200
    WHEN 'villa' THEN 24000 + ((t.gx + t.gy) % 4) * 2500
    ELSE 12000 + ((t.gx * 5 + t.gy * 3) % 5) * 1800
  END AS base_price,
  CASE
    WHEN t.gx = 24 AND t.gy = 24 THEN 'Galaxy Mall'
    WHEN t.gx = 22 AND t.gy = 23 THEN 'Asteron Tower'
    WHEN t.gx = 27 AND t.gy = 27 THEN 'Markaziy Plaza'
    WHEN t.gx = 25 AND t.gy = 19 THEN 'Oltin Biznes Markaz'
    WHEN t.gx = 30 AND t.gy = 10 THEN 'Chorsu Galereya'
    WHEN t.gx = 36 AND t.gy = 38 THEN 'Mirzo Villas'
    WHEN t.gx = 41 AND t.gy = 21 THEN 'Bunyodkor Plaza'
    WHEN t.gx = 19 AND t.gy = 26 THEN 'Yulduz Tower'
    ELSE NULL
  END AS custom_name,
  CASE WHEN (t.gx * 31 + t.gy * 17) % 8 = 0 THEN
    (ARRAY[
      '11111111-1111-1111-1111-111111111111',
      '22222222-2222-2222-2222-222222222222',
      '33333333-3333-3333-3333-333333333333',
      '44444444-4444-4444-4444-444444444444',
      '55555555-5555-5555-5555-555555555555',
      '66666666-6666-6666-6666-666666666666',
      '77777777-7777-7777-7777-777777777777',
      '88888888-8888-8888-8888-888888888888',
      '99999999-9999-9999-9999-999999999999',
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'dddddddd-dddd-dddd-dddd-dddddddddddd',
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'ffffffff-ffff-ffff-ffff-ffffffffffff',
      'a0a0a0a0-a0a0-a0a0-a0a0-a0a0a0a0a0a0',
      'b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1',
      'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2',
      'd3d3d3d3-d3d3-d3d3-d3d3-d3d3d3d3d3d3',
      'e4e4e4e4-e4e4-e4e4-e4e4-e4e4e4e4e4e4'
    ]::uuid[])[1 + (t.gx * 13 + t.gy * 7) % 20]
  END AS owner_id,
  COALESCE(CASE WHEN (t.gx * 31 + t.gy * 17) % 8 = 0 THEN 1 + (t.gx + t.gy) % 2 END, 1) AS level,
  CASE WHEN (t.gx * 31 + t.gy * 17) % 8 = 0 THEN now() - interval '30 days' END AS owned_at
FROM typed t;