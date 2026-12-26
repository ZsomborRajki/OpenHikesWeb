#!/bin/sh
# Preserve reference geometry in both passes. Wildcards in a comma
# list are literal, so the language pattern needs its own expression.
set -eu
osmium tags-filter -t -e "$(dirname "$0")/names-tags.txt" "$1" -o "$2/features.osm.pbf"
osmium tags-filter -t "$2/features.osm.pbf" nwr/name 'nwr/name:*' nwr/official_name nwr/alt_name nwr/int_name -o "$2/named.osm.pbf"
