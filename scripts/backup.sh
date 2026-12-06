#!/bin/sh
# Daily backup of the messenger data on the server, run by cron:
#   /etc/cron.d/messenger-backup -> 17 3 * * * root /opt/messenger/scripts/backup.sh
# Keeps the three newest archives in $BACKUP_DIR and deletes the older ones.
#
# An archive holds a consistent copy of the database (messenger.db), the push
# keys (vapid.json), the uploaded avatars and the pictures sent in chats. To restore: stop the container,
# unpack the archive into the volume, rename backup.db to messenger.db, start.
set -eu

BACKUP_DIR=${BACKUP_DIR:-/root/messenger-backups}
CONTAINER=${CONTAINER:-messenger-messenger-1}
VOLUME_DIR=${VOLUME_DIR:-/var/lib/docker/volumes/messenger_messenger-data/_data}
KEEP=3

mkdir -p "$BACKUP_DIR"

# VACUUM INTO writes a consistent copy even while the server is writing.
docker exec "$CONTAINER" node -e "
    const fs = require('node:fs');
    const { DatabaseSync } = require('node:sqlite');
    fs.rmSync('/data/backup.db', { force: true });
    new DatabaseSync('/data/messenger.db').exec(\"VACUUM INTO '/data/backup.db'\");
"

archive="$BACKUP_DIR/messenger-$(date -u +%Y%m%d-%H%M%S).tgz"
tar -czf "$archive" -C "$VOLUME_DIR" backup.db vapid.json uploads chat-files
rm -f "$VOLUME_DIR/backup.db"

# Newest first; everything after the first $KEEP goes.
ls -1t "$BACKUP_DIR"/*.tgz | tail -n +$((KEEP + 1)) | while read -r old; do
    rm -f -- "$old"
done

echo "$(date -u +%FT%TZ) backup $archive ($(du -h "$archive" | cut -f1))"
