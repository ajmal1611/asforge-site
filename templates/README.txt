AS Forge video templates: how to add your own

1. Put your template pictures in:   templates/overlays/   (PNG with a transparent middle, same shape as the video)
   Put optional music in:           templates/music/      (MP3 or M4A)
2. Add an entry to templates/templates.json, like this:

{
  "templates": [
    {
      "id": "my-eid-reel",
      "name": "Eid Reel",
      "overlay": "/templates/overlays/eid-frame.png",
      "music": "/templates/music/eid.mp3",
      "set": { "shape": "tall", "fit": "blur", "look": "warm", "text": "Eid Mubarak", "textPos": "top", "textStyle": "yellow", "textFor": "5", "vignette": 20 }
    }
  ]
}

3. Commit and push. The template appears in the Templates list on /tools/video-templates.

Keys you can use inside "set": shape (tall, sq, wide, orig), fit (cover, blur, contain), look (none, vivid, warm, cool, cinematic, bw, fade),
frame (none, border, gold, neon, brackets, cinema, polaroid), detail (crisp, natural, ultra), haze (true/false), portrait (true/false),
text, textPos (top, middle, bottom), textStyle (white, yellow, dark, plain), textSize (0.045, 0.06, 0.08, 0.1), textFor (0, 3, 5),
bright, contrast, sat, warm (all -50..50), vignette (0..100), sharpAdj (0..50), zoom (100..300), speed, fadeIO (true/false), tab ("slides").
Only files under /templates/ are allowed for "overlay" and "music".
