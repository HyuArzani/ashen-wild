-- Ashen Wilds archipelago (M13, 02 §19). island_count is the number of islands in the world's plan, rolled
-- from the seed once at creation by the web app's world service (the room keeps the full plan in the save).
-- Worlds created before M13 had two islands, hence the default. Idempotent.
alter table ashen_worlds add column if not exists island_count integer not null default 2 check (island_count between 2 and 5);
