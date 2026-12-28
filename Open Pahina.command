#!/bin/sh
# Double-click me. Starts Pahina on this Mac and opens it in the browser. Close the Terminal window to stop it.
cd "$(dirname "$0")"
if curl -s -o /dev/null --max-time 2 http://localhost:8732; then open http://localhost:8732; exit; fi
(sleep 1; open http://localhost:8732) &
exec sh serve.sh
