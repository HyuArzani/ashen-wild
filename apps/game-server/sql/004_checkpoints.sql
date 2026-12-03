-- Ashen Wilds checkpoints (M11, 04 §15). The game server is the only writer of
-- ashen_world_members.checkpoint_island_id (like last_played_at): it records the
-- island of each player's current checkpoint so the directory can show it without
-- parsing a save. Null means the world's first island. Idempotent.
alter table ashen_world_members add column if not exists checkpoint_island_id text;
