#!/bin/bash
# fetch one day, filter, delete raw
d=$1; o=/tmp/ais/out/$d.parquet; [ -s $o ] && exit 0
r=/tmp/ais/raw-$d.parquet
for i in 1 2 3; do curl -s -f -o $r https://ocmgeodatastor1.blob.core.windows.net/marinecadastre/ais2024/ais-$d.parquet && break; sleep 5; done
python3 -I "$(dirname "$0")/filter_ais.py" $r $o && rm -f $r
