_web-clean:
	rm -rf out/$(BUILD_DIR)
	mkdir -p out/$(BUILD_DIR)/control
	mkdir -p out/$(BUILD_DIR)/data

_web-conffiles:
	cp ipk/conffiles out/$(BUILD_DIR)/control/conffiles
	@if [[ "$(BUILD_DIR)" == "web-openwrt" ]]; then \
		sed -i -E "s#/opt/#/#g" out/$(BUILD_DIR)/control/conffiles; \
	fi

_web-control:
	echo "Package: nfqws-keenetic-web" > out/$(BUILD_DIR)/control/control
	echo "Version: $(VERSION)" >> out/$(BUILD_DIR)/control/control
	echo "Depends: php8-cgi, php8-mod-session, php8-mod-curl, lighttpd, lighttpd-mod-cgi, lighttpd-mod-setenv, lighttpd-mod-rewrite, lighttpd-mod-redirect" >> out/$(BUILD_DIR)/control/control
	echo "License: MIT" >> out/$(BUILD_DIR)/control/control
	echo "Section: net" >> out/$(BUILD_DIR)/control/control
	echo "URL: https://github.com/nfqws/nfqws-keenetic-web" >> out/$(BUILD_DIR)/control/control
	echo "Architecture: all" >> out/$(BUILD_DIR)/control/control
	echo "Description:  NFQWS2 service web interface" >> out/$(BUILD_DIR)/control/control
	echo "" >> out/$(BUILD_DIR)/control/control

_web-scripts:
	@if [[ "$(BUILD_DIR)" == "web-openwrt" ]]; then \
	  cp ipk/postinst-openwrt out/$(BUILD_DIR)/control/postinst; \
	else \
		cp ipk/postinst out/$(BUILD_DIR)/control/postinst; \
	fi

# Entware opkg preserves the numeric IDs stored in the archives.
_web-ipk: export TAR_OPTIONS := $(TAR_OPTIONS) --owner=0 --group=0 --numeric-owner
_web-ipk:
	make _web-clean

	# control.tar.gz
	make _web-conffiles
	make _web-control
	make _web-scripts
	tar czvf out/$(BUILD_DIR)/control.tar.gz -C out/$(BUILD_DIR)/control .

	# data.tar.gz
	mkdir -p out/$(BUILD_DIR)/data$(ROOT_DIR)/share/www/nfqws
	cp -r web/dist/. out/$(BUILD_DIR)/data$(ROOT_DIR)/share/www/nfqws
	#sed -i -E "s#__VERSION__#v$(VERSION)#g" out/$(BUILD_DIR)/data$(ROOT_DIR)/share/www/nfqws/index.html

	mkdir -p out/$(BUILD_DIR)/data$(ROOT_DIR)/etc/lighttpd/conf.d
	cp etc/lighttpd/conf.d/entware.conf out/$(BUILD_DIR)/data$(ROOT_DIR)/etc/lighttpd/conf.d/80-nfqws.conf
	cp etc/lighttpd/nfqws-port.awk out/$(BUILD_DIR)/data$(ROOT_DIR)/etc/lighttpd/
	cp etc/nfqws_web.conf out/$(BUILD_DIR)/data$(ROOT_DIR)/etc/nfqws_web.conf
	tar czvf out/$(BUILD_DIR)/data.tar.gz -C out/$(BUILD_DIR)/data .

	# ipk
	echo 2.0 > out/$(BUILD_DIR)/debian-binary
	tar czvf out/$(FILENAME) -C out/$(BUILD_DIR) control.tar.gz data.tar.gz debian-binary

_web-apk:
	make _web-clean
	make _web-conffiles
	make _web-scripts

	mkdir -p out/$(BUILD_DIR)/data$(ROOT_DIR)/www/nfqws
	cp -r web/dist/. out/$(BUILD_DIR)/data$(ROOT_DIR)/www/nfqws
	sed 's#/opt/etc/nfqws2/#/etc/nfqws2/#g' web/dist/strategies/catalog.json > out/$(BUILD_DIR)/data$(ROOT_DIR)/www/nfqws/strategies/catalog.json
	#sed -i -E "s#__VERSION__#v$(VERSION)#g" out/$(BUILD_DIR)/data$(ROOT_DIR)/www/nfqws/index.html

	mkdir -p out/$(BUILD_DIR)/data$(ROOT_DIR)/etc/lighttpd/conf.d
	cp etc/lighttpd/conf.d/openwrt.conf out/$(BUILD_DIR)/data$(ROOT_DIR)/etc/lighttpd/conf.d/80-nfqws.conf
	cp etc/lighttpd/nfqws-port.awk out/$(BUILD_DIR)/data$(ROOT_DIR)/etc/lighttpd/
	cp etc/nfqws_web.conf out/$(BUILD_DIR)/data$(ROOT_DIR)/etc/nfqws_web.conf

web-entware:
	@make \
		BUILD_DIR=web \
		FILENAME=nfqws-keenetic-web_$(VERSION)_all_entware.ipk \
		_web-ipk

web-openwrt:
	@make \
		BUILD_DIR=web-openwrt \
		ROOT_DIR= \
		_web-apk
