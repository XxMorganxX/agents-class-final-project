---
description: Open Pi beside this session to check you understand the system Claude is building
allowed-tools: Bash(node *)
---
!`node "${CLAUDE_PLUGIN_ROOT}/bin/pi-launch.mjs" "${CLAUDE_SESSION_ID}" "${CLAUDE_PROJECT_DIR}"`

The line above is from Pi, a learning sidecar the user just opened. Pi follows this session and asks the user questions in its own window while you work. Repeat Pi's line to the user in one sentence, then wait for their next request. Don't start any other work, and don't change how you work because Pi is open.
