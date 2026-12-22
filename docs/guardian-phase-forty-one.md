# Phase 41 — Shared rooms and collapsible reports

## Reserve a room

Portal managers can open Bookings & Rooms in the dashboard. Add a room and its occupancy limit once. Select a room, choose Space, Service or Event, and enter the local start time, expected attendance, duration, setup and cleanup. Use a recognizable reservation name. Other managers on that portal can see the name. Keep personal information out of it.

Check the time. The preview lasts five minutes and does not hold the room. Confirm to reserve the entire block. An hour of use with fifteen minutes on each side needs ninety minutes. A second reservation may begin at the exact end. Release a reservation from the upcoming list with a second confirmation. The dashboard shows up to 50 upcoming blocks.

In your private Leo conversation, try “Plan an event”, “Plan a room” or “Plan a service”. The calculator is local. Managers can also check and confirm room time. The room ledger protects reservations made here. Existing appointments and event venue text do not create reservations automatically. Manage provider hours and event registration separately. No charges or supplier calls.

## Nimue

Reports groups the portal and Guardian briefings on demand. Tap Reports again or Collapse reports to return. Traffic and operational data retain their permissions. These mobile changes follow Play Alpha 212 and require a later build.

## Operations

Before deployment apply scripts/guardian-rooms.sql once on PostgreSQL. It creates two dedicated tables and an exclusion constraint on room ID and the half-open occupied time interval. No extension is required. Verify the constraint exists before enabling writes. Production smoke checks should use read-only queries. Test collisions in temporary tables.
