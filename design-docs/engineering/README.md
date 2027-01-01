# Engineering

## Executive summary

This section covers how the game is run and released, and what the code reviews left to do. The game ships as Docker images for the client, the server and the optional hub. The serious findings from the reviews of October 2026 are fixed; what remains is speed in big fights, web hardening and tidying.

**Key points**

- The server updates each match ten times a second, so all the work of an update must fit well within 100 ms.
- Speed limits are checked by the normal test run, and failing one counts as a regression.
- About 20 matches at once fit the default settings. Allow 2 GB of memory for that.

**Decisions**

- **Matches run in worker threads** (2026-12-28): one fewer than the processors available, and never more than 15.
- **Production gets 16 of the server's 32 processors.** This setting has not been tested yet.
- **Images are published only for version tags**, or by hand.
- **The server sits behind a reverse proxy** and publishes no ports by default.
- **Developer tools never reach players**: the client build fails if they do, and the production server refuses their commands.
- **Audio we may not redistribute stays out of the repository and the images.**

**Open**

- Speed in big fights: effects, the side panel, textures made mid-fight, and the program interpreter.
- Security: a Content-Security-Policy, the reconnect token in the address, and workflow permissions.
- Needs a design decision: clearer match and player states in the server.

## Documents

- [REVIEW.md](REVIEW.md): open code review actions (performance, security, engine, server, client)
- [deployment.md](deployment.md): running locally, Docker, CI images, assets
- Working rules and performance goals: [AGENTS.md](../../AGENTS.md)
