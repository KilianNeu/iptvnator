FROM 4gray/iptvnator:sha-55d23f19a097

COPY run.sh /usr/local/bin/ha-run
COPY ratings.mjs trailers.mjs /opt/ratings/
COPY ratings-location.conf /tmp/ratings-location.conf

# The rating cache is served beside the original API, on the same port. The
# build stops when the image's nginx template no longer has the expected line.
RUN chmod +x /usr/local/bin/ha-run \
    && T=/etc/nginx/http.d/default.conf.template \
    && grep -q '^    location /api/ {$' "$T" \
    && awk '/^    location \/api\/ \{$/ { while ((getline line < "/tmp/ratings-location.conf") > 0) print line } { print }' "$T" > /tmp/t \
    && cat /tmp/t > "$T" \
    && grep -q 'location /ratings/' "$T" \
    && rm /tmp/t /tmp/ratings-location.conf

CMD ["ha-run"]
