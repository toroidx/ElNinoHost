# Android 17 Compatibility — OnePlus 13R (ARM64, Stock, Unrooted)

## Hotspot DHCP & DNS Restrictions
- OxygenOS Personal Hotspot runs an embedded `dnsmasq` instance bound to the AP interface (`ap0`, `swlan0`, or `wlan1`).
- DHCP Option 6 pushes the phone’s gateway IP on **UDP/TCP port 53**.
- Android exposes no public API to modify DHCP Option 6, inject custom DNS records, or advertise a non-53 DNS port.

## Privileged Ports (< 1024)
- `CAP_NET_BIND_SERVICE` is stripped from `untrusted_app` domains.
- TCP `80`, TCP `443`, TCP `53`, and UDP `53` fail with `EACCES`, and port `53` also collides with hotspot `dnsmasq`.
- Unprivileged ports (default `8080` HTTP, `8443` HTTPS, `8053` UDP DNS) bind cleanly without root.

## VpnService & Tethered Routing
- `VpnService` (`tun0`) captures **on-device app traffic only**.
- Tethered hotspot client traffic traverses kernel forwarding (`tetherctrl_FORWARD`, `oem_fwd`, BPF offload) and bypasses `tun0`.

## Local Network Access & Android 15–17 16 KB Pages
- Android 15/16/17 devices configured for 16 KB memory pages require native `.so` libraries aligned to `0x4000`.
- `CMakeLists.txt` links `libelnino-node-bridge.so` with `-Wl,-z,max-page-size=16384`. Your supplied `libnode.so` must also be 16 KB aligned.
- Android 16/17 tightens local-network access controls; test client-to-gateway reachability from an actual second device on the hotspot.

## Strict Three-Tier Reachability Model
1. **Tier 1 — Local Loopback (`127.0.0.1:<port>`)**: Confirms a listener is open in this process.
2. **Tier 2 — Phone Interface IP (`<hotspot-ip>:<port>`)**: Confirms binding beyond loopback on the phone itself.
3. **Tier 3 — External Remote Device**: Verified **only** when a real HTTP/HTTPS/DNS packet arrives from a remote IP different from `127.0.0.1` and all phone interface IPs.
- Self-test results (`mode: "bridge-selftest"`) are explicitly flagged and **never** counted as proof that the original ElNino server works.
