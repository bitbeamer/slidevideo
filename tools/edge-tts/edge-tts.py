import asyncio
import html
import json
import sys
import edge_tts

async def main():
    request = json.load(open(sys.argv[1], encoding="utf-8"))
    communicate = edge_tts.Communicate(request["text"], request["voice"], boundary="WordBoundary", **request["options"])
    words = []
    with open(request["audio"], "wb") as audio:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                words.append({"text": html.unescape(chunk["text"]), "start_ms": chunk["offset"] / 10000, "end_ms": (chunk["offset"] + chunk["duration"]) / 10000})
    print(json.dumps({"words": words, "version": edge_tts.__version__}))

asyncio.run(main())
