// The fitting models: one entry per family (see fittings.js). Written by `node scripts/fittings.mjs approve`, which
// rewrites this whole file, so keep it plain data. Hand edits are fine.
export default {
  "hinge": {
    "label": "concealed cup hinge",
    "noun": "hinge",
    "looks": "a round cup sunk in a 35 mm hole in the door, with an arm that reaches across to a mounting plate on the side panel",
    "turns": "self",
    "forms": {
      "mount": {
        "slide-on": "the arm slides under a screw on the plate, which is then tightened",
        "clip-on": "the arm clicks onto the plate, no screw on top"
      },
      "flange": {
        "plate": "a flat flange with cut-off corners",
        "round": "a flange with rounded ends"
      }
    },
    "sizes": {},
    "place": "\"at\" = the centre of its cup on the door's inside face, usually 21–23 mm from the edge it hangs on, \"dir\" out of that face, no \"roll\" (it turns itself). Its two cup screws are separate screw entries in the door, 24 mm either side of the cup centre along that edge and 6 mm further from the edge. Never a \"shape\".",
    "source": "ANDREA 2D 1803 manual, step 9 drawing"
  },
  "hinge_plate": {
    "label": "mounting plate of a concealed cup hinge",
    "noun": "mounting plate",
    "looks": "a small metal plate with a raised middle rail, screwed to the side panel, that the hinge's arm fixes to",
    "turns": "self",
    "forms": {
      "mount": {
        "slide-on": "a screw on top of the rail that the arm slides under; the same as its hinge",
        "clip-on": "no screw on top, the arm clicks on; the same as its hinge"
      },
      "plate": {
        "cross": "wings with screws above and below the raised middle",
        "straight": "a narrow plate with its screws in line with the rail, front and back"
      }
    },
    "sizes": {},
    "place": "\"at\" = its centre on the side panel's inside face, level with its hinge, usually 37 mm from the front edge, \"dir\" out of that face, no \"roll\" (it turns itself). Never a \"shape\".",
    "source": "ANDREA 2D 1803 manual, step 9 drawing"
  }
};
