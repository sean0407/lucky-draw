drop table if exists rate_limits, draws, participants, entries, campaigns;
drop function if exists guard_draw_commit, guard_draw, guard_participant, guard_entry, guard_campaign, app_now;
