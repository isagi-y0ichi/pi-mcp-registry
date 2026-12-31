# MCP registry

Every MCP server your [Pi Roam](https://github.com/earendil-works/pi/tree/main/apps/roam) agent can use, in one pane.
Switch them on and off, add new ones by pasting, and watch the calls as they happen.

[![Switching servers, pasting a new one and watching an agent's calls arrive](docs/demo.gif)](docs/demo.mp4)

[Watch it in full quality](docs/demo.mp4). The demo runs on a throwaway Pi with made-up data and scripted answers.

## Install

You need [Pi Roam](https://github.com/earendil-works/pi/tree/main/apps/roam) 1.12 or later. On the Plugins page choose
**Add plugin**, or run this while Pi Roam is running:

```sh
pi-roam plugin install git:github.com/isagi-y0ichi/pi-mcp-registry
```

To update it later: `pi-roam plugin update git:github.com/isagi-y0ichi/pi-mcp-registry`.

Then open a session, press the "+" of its tabs and choose **MCP**.

## What it does

- **Switch servers per session.** Each server has a switch, and shows whether it is running.
- **Add by pasting.** Paste an `mcp.json`, a command line such as `npx -y @modelcontextprotocol/server-memory`, or an
  address. You see what it read before you add it.
- **Read the setup.** A server's `mcp.json` entry shows as fields, with secrets masked. The file opens in your text editor.
- **Check the connection.** One press finds the program, shakes hands and lists the tools, and says which step failed.
- **Trace the calls.** Every call agents make shows as a timeline: how long it took, what went in, what came out, what failed.
- **Know the tools.** What each one takes and gives, how often it was called, when it was last used and how long it takes.

![An agent's calls as a timeline, one opened to show its input and answer](docs/calls.png)

## The two files

| | Shared: `~/.config/pi/server/<name>/mcp.json` | Per session: `~/.config/pi/mcp.json` |
| --- | --- | --- |
| Runs | one connection for the whole Pi | a program per session |
| `env` | not taken by Pi | taken |
| Switched in one session | yes | no, follows its default |

A new server goes into the shared file unless it has `env`. Pi takes `headers` and `oauth` from neither: it signs in itself.

## Good to know

- **Only the Pi's owners** can add servers, change the files and read the calls.
- **Calls are stored on your own Pi** for 30 days: the tool, when, how long, and the first 20,000 characters of its input and
  answer, with the newest 200 images. Values in fields with secret-looking names are masked in the input; answers are kept as
  they came.
- **Your files are safe to edit by hand.** Each write reads the file again first and replaces it whole. A file that doesn't
  parse is never written to.
- **A check** starts the server once and never signs in.
- A program outside the PATH Pi runs with (Homebrew's `npx`) is written as `/usr/bin/env PATH=<folder>:… npx …`.

## Develop

```sh
npm install --ignore-scripts
npm run check
npm test        # needs Node 26.15 and Chrome or Chromium (CHROMIUM_BIN names one it doesn't find)
```

Tested with Pi Roam 1.12.0.

## License

[MIT](LICENSE). This is a community plugin, not made or endorsed by Earendil.
