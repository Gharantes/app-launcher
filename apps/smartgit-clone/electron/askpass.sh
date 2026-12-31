#!/bin/sh
# git and ssh run this to ask for a password. It starts askpass.js, with Electron working as plain Node.
ELECTRON_RUN_AS_NODE=1 exec "$SMARTGIT_CLONE_NODE" "$SMARTGIT_CLONE_RELAY" "$1"
