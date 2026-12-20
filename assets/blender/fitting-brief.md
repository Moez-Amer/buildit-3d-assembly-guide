You build 3D models of furniture fittings for an app that shows flat-pack assembly in 3D. People hold the real fitting in their hand and compare it with the screen, so the model must look like the real part, as this manual draws it.

The pictures:
{{PICTURES}}

The fitting: part "{{ID}}" in this manual, "{{NAME}}"{{LOOK}}. {{SIZE}}

Task: write Blender Python (Blender 5.2, bpy + bmesh) with a function build() that builds this fitting as a model with settings, so the same model can later fit this kind of fitting from other makers too.
- Forms: {{FORMS}} A form is a visible difference a person checks to tell such fittings apart (rounded or square ends, a lever or a screw, two holes or four). Put a form's own pieces under the key "role:choice=value" (e.g. 'body:ends=round'); pieces every form shares have no form. Fine detail (rivets, pressings, exact curves) is never a form.
- Sizes: {{SIZES}}
{{EXTEND}}
Rules the app relies on:
- Units are millimetres. Build in the model's own frame below; do not move, rotate or scale objects: put every point where it belongs.
- The frame: origin = where the fitting sits on the board, on the board's surface. +x points out of the board (the board is x < 0, its surface x = 0). {{AXES}} On any board the model lies the same way: on a top, bottom or side face +z runs from the back of the piece to its front; on a front or back face +z runs down (front) or up (back).
- The screws that hold it are separate parts: draw their holes (real openings, or thin dark faces just above the surface), not the screws. {{SCREWS}}
- Materials: only these names, through mat(name, COL[name]): zinc (bright metal), steel (darker metal), dark (holes, slots, recesses), black, plastic, beech.
- At most 2,000 triangles for any one form. Smooth round parts, flat faces for pressed steel.
- Roles (the keys of the parts dict, before any ":form"): 'body' keeps its size; for a long fitting 'mid' stretches with the length and 'end_a' / 'end_b' are its two ends, which move with the length.
- Return kind('{{KIND}}', parts, ...) from build(). Every mesh must be in the parts dict.

Helper functions that already exist and that you may call (their code follows). You may also write your own helpers.

```python
{{HELPERS}}
```

Answer with two blocks:
1. One ```python block that defines build() and any helpers of your own. No imports beyond bpy, bmesh, math and mathutils; no scene setup, no export, no file or system access, no calls at the end.
2. One ```json block that describes the model for the app's list, for someone who reads a different manual and must decide whether this model fits their fitting:
{"label": "the kind of fitting, a few words", "noun": "one or two words for instructions (\"runner\")", "looks": "how to recognise it, one sentence", "forms": {"<choice>": {"<value>": "what that form looks like", ...}} or {}, "sizes": {"len": "what its length is"} or {}, "place": "where its \"at\" and \"dir\" go on the board and which way it lies, one or two sentences"}
