# Phase 45 · The lesson and the room

In a private chat with Leo, enter “Plan a service”. Managers can also open Dashboard → Bookings & Rooms. Pick the service date and duration, find provider times and choose Compare rooms. This loads the room calendar for that week. Check that the device and provider use the same local clock. Review headcount, setup and cleanup. The match list excludes rooms that are too small or occupied during the full interval. A partial calendar cannot establish a match.

Check the room time before confirming. A provider opening is a snapshot. Confirm the provider separately on the booking page. If an appointment already exists, link it from the calendar instead of reserving twice.

## Changing dates

Managers can open Room blocks this week on the dashboard and expand Manage weekly dates. Choose one date or this and later dates. For a move, load the dates, edit the starts and preview. For a release, review the affected dates. Confirm while the five-minute preview is current. A conflict leaves the original dates intact. Changes retain the room, duration and setup and cleanup allowances.

New weekly reservations share a series ID. Previous reservations remain individual because no reliable grouping was recorded. Edit linked events and appointments at the source. Series management is dashboard-only.

## Deployment

Apply scripts/guardian-series.sql after guardian-links.sql and before the new API goes live. The migration adds a nullable identifier and a partial index and leaves all existing reservations in place. Validate with temporary schedules, never with customer bookings.
