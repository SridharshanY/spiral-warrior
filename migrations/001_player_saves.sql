-- Apply in a single transaction. Import existing player IDs before creating accounts.
CREATE SCHEMA spiral_warrior;
REVOKE ALL ON SCHEMA spiral_warrior FROM PUBLIC;

CREATE TABLE spiral_warrior.players (
    player_id integer PRIMARY KEY CHECK (player_id > 0)
);

-- Multiple legacy login names can point to the same player.
CREATE TABLE spiral_warrior.accounts (
    account_name text PRIMARY KEY CHECK (account_name <> '' AND account_name = lower(btrim(account_name))),
    player_id integer NOT NULL REFERENCES spiral_warrior.players
);

-- Insert each checkpoint as a new revision. A stale writer must reload on conflict.
CREATE TABLE spiral_warrior.save_revisions (
    player_id integer NOT NULL REFERENCES spiral_warrior.players,
    revision bigint NOT NULL CHECK (revision > 0),
    saved_at timestamptz NOT NULL DEFAULT now(),
    state jsonb NOT NULL,
    PRIMARY KEY (player_id, revision),
    CHECK (state ?& ARRAY['id','topParts','midParts','botParts','rogueMap','rogueLevelProcess']),
    CHECK (state->'id' = to_jsonb(player_id)),
    CHECK (jsonb_typeof(state->'topParts') = 'array'
       AND jsonb_typeof(state->'midParts') = 'array'
       AND jsonb_typeof(state->'botParts') = 'array'
       AND jsonb_typeof(state->'rogueMap') = 'object'
       AND jsonb_typeof(state->'rogueLevelProcess') = 'array')
);
