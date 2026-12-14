GEMINI ASSETS
=============
Original art for Reserve, drawn with Gemini and cleaned up on its real pixel grid.
Everything is transparent PNG pixel art, safe to scale with nearest-neighbour only.
Replaces the Prison Architect art (personal use only). Not wired into the game yet.

SCALE
-----
One tile = 32 art pixels, drawn at 2x, so one tile = 64 screen px.
Furniture, people, chair and cash machine are drawn at 2x already.
Doors are drawn at 1x (64x64 = one tile exactly).

FOLDERS
-------
furniture/
  Each sheet is three frames side by side: FRONT (south), BACK (north), SIDE (west).
  East = the west frame flipped horizontally.
  Frames sit side by side with an 8px transparent margin each side, so a frame is
  art width + 16. The tile is the art area, not the margin. All frames in a sheet
  share one height and the art sits on the bottom edge. Anything taller than its
  tile overflows upward.
  cash_machine, filing_cabinet, safe : 1 tile wide (64px art)
  chair                              : 1 tile wide
  desk, teller_counter               : front/back 2 tiles wide (128px art for the
                                       counter, 112px for the desk), side 1 tile wide
                                       and 2 tiles tall. Counters are exactly two
                                       tiles long so they join end to end.
  The desk is shown as seen from the staff side. The teller counter FRONT frame is
  the customer side, BACK is the staff side with the cash drawer.
  The cash machine has no item type in the game yet.

doors/
  Each sheet is two 64x64 frames: FLAT (face-on) then EDGE (thin leaf).
  wooden_door = double door with windows, vault_door = riveted steel, brass wheel.
  Flat is used in a wall running left-right, edge in a wall running up-down.

people/people.png
  96x96 frames, four per row: front, back, side (facing left), front smiling.
  Rows top to bottom:
    1 teller
    2 loan officer
    3-5 everyday customers (green hoodie, beige coat with handbag, orange high-vis)
    6-8 smarter customers (dark blazer, grey suit with briefcase, camel coat and cap)
  The game's current people sheet is 64px cells; these are 96px.

walls-and-floors/
  brick_wall.png   4x4 grid of 64px pieces. Piece index = connection mask:
                   north=1, east=2, south=4, west=8. Index 0 is an isolated post.
                   col = index % 4, row = index // 4.
                   Pieces have see-through gaps: draw the floor under them first.
  wooden_floor.png two seamless 64px plank tiles, mix them for variety.

previews/    Mock-ups made from the assets, for a quick look only.
gemini-originals/   The raw Gemini images the sheets were cut from, one per item,
                    in case anything needs redrawing.

GROUND AND ROAD (ground-and-road/)
---------------------------------
Each file is one 64x64 tile (32 art px drawn at 2x), seamless on all sides.
Base textures for dirt and tarmac come from Ludo.ai's Tileset Generator
(raw outputs in ludo-originals/); the pavement slabs, kerbs, white edge lines
and centre dash are drawn in code so they line up exactly.

  dirt.png                   default outdoor ground
  pavement_plain.png         one slab per tile; joint on bottom and right edges
  pavement_kerb_east.png     slab with kerbstones on the east edge
  pavement_kerb_west.png     mirror of the above
  tarmac.png                 plain road surface
  tarmac_edge_line_west.png  solid white line near the west edge
  tarmac_edge_line_east.png  mirror of the above
  tarmac_centreline.png      one white dash per tile, tiles vertically

Road columns west to east (roadTextureAt column 0..7):
  0 pavement_kerb_east, 1 tarmac_edge_line_west, 2 tarmac, 3 tarmac_centreline,
  4 tarmac, 5 tarmac_edge_line_east, 6 pavement_kerb_west, 7 pavement_plain
(column 6 now has a kerb facing the road; the PA version had none.)
See previews/road_and_dirt.png.
