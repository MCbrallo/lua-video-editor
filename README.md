<picture><source media="(max-width: 700px) and (prefers-color-scheme: dark)" srcset=".github/header-narrow-dark.svg"><source media="(max-width: 700px)" srcset=".github/header-narrow-light.svg"><source media="(prefers-color-scheme: dark)" srcset=".github/header-wide-dark.svg"><img src=".github/header-wide-light.svg" width="100%" alt="Lua. A video editor for Windows where you and any AI share one timeline."></picture>

![Lua, the editor](docs/editor.png)

Lua is a video editor for Windows that an AI assistant can use directly. It includes an MCP connector, so any assistant that supports MCP can open a project, read the timeline and make edits such as cuts, colour, captions and music. Every change the AI makes shows up on the timeline as a normal edit that you can adjust or undo. The AI has its own undo history, separate from yours.

Lua also works on its own as a full editor, with a multitrack timeline, colour correction, captions, editing by transcript and export to DaVinci Resolve. It is in development and not released yet. The name is Galician for Moon.

## Built with

Python with FastAPI for the server and rendering, pywebview for the window, and React with TypeScript for the interface. The heavier models, for transcription and background removal, are downloaded on first use from [lua-componentes](https://github.com/MCbrallo/lua-componentes).

The MCP connector is in `app/mcp`. The guides in `app/mcp/guia` are part of the product. The connector hands them to the assistant so it knows how to cut, grade and caption in Lua.

The editor was first called Montaxe. Project folders still end in `.montaxe` and some saved settings keep that prefix, so projects made with earlier versions still open.

## Run it

```powershell
py -3.12 -m venv app\entorno
app\entorno\Scripts\python -m pip install -r app\requisitos.txt
cd app\ui; npm install; npx vite build; cd ..\..
app\entorno\Scripts\python -X utf8 app\servidor\ventana.py
```

Lua needs Windows 10 or 11, Python 3.12, Node 20 and ffmpeg. To connect an assistant, point it at `app/mcp/lua_mcp.py` while Lua is open.

## How it was made

I designed Lua and decided what it does, how it looks and how the AI connector behaves. The code was written by AI coding agents working from my instructions. I reviewed what they produced, set the checks it has to pass and tested it before publishing. Code comments are in Spanish.

This repository is a public snapshot. Development happens in a private repository, so the history here starts at the published version.

## Licence

No licence yet, so all rights are reserved. Fonts and models keep their own open licences, listed in `app/LICENCIAS`.

Made by [Michael Cebral](https://mcebral.com) in Lugo, Galicia.
