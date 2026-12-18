BEGIN {
    while ((getline < config) > 0) {
        sub(/;.*/, "")
        gsub(/^[[:space:]]+|[[:space:]]+$/, "")

        if (/^\[/) {
            in_web = ($0 == "[web]")
            if (in_web) port = 0
        } else if (in_web && /^port[[:space:]]*=/) {
            sub(/^port[[:space:]]*=[[:space:]]*/, "")
            if (/^"[0-9]+"$/) gsub(/"/, "")
            port = /^[0-9]+$/ ? $0 + 0 : 0
        }
    }

    if (port < 1 || port > 65535 || port == 8088) port = 90
    printf "var.nfqws_port = \"%d\"\n", port
}
