# SEV-2 · Multiplayer flight deck hidden on desktop

**Reported December 20, 2026.** A guest could use drones but could not find aircraft when selecting a carrier or city. The impact was loss of access to core orders through the default desktop selection flow. Both seats were susceptible. The number of affected matches and the first affected release are unknown.

## Evidence

On production revision `b378c7e`, multiplayer enabled Simple controls for both seats. The desktop hangar received a null base unless the player expanded More orders, selected a drone host or had a city strike or drone order that qualified for an exception. Phones used a separate deck tab. No aircraft had been removed. A simulation check across 120 match configurations found matching ready counts and carrier complements for both seats.

## Five whys

1. **Why did aircraft appear missing?** Selecting a carrier or airfield left the desktop hangar hidden.
2. **Why did drones work?** The compact menu made exceptions for drone hosts and certain city orders. An ordinary carrier with fighters failed that condition.
3. **Why did multiplayer trigger it?** Starting a network session implicitly enabled the compact menu, independent of seat or player preference.
4. **Why could presentation remove an entire capability?** A display preference and actual base eligibility shared the same null-base control path. Other branches also suppressed fleet commands, sensors and range information.
5. **Why did tests pass?** The two-seat test expanded More orders before trying a transfer. The guided test explicitly required the hidden panel. Neither asserted that a fresh player could reach the aircraft immediately on both seats.

## Resolution and prevention

Remove Simple controls and its expansion buttons. Keep tutorial guidance separate from order visibility. Retain the phone flight-deck tab. Verify that each desktop seat opens aircraft rows at its capital and carrier before any menu expansion, then completes a transfer. Check sensor controls and range information during guided play.

The guided browser test also reproduced a port label underneath the taller sensor panel. Reserve clearance for nearby map labels above the desktop command window. Keep real pointer clicks in the test so overlapping controls fail visibly.

For future order changes, exercise the first selection on both seats, a real order through turn resolution and touch navigation. Check capability visibility before interacting with optional controls.
