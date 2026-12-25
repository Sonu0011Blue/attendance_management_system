import ipaddress

from django.conf import settings


def ip_in_ranges(ip: str, ranges) -> bool:
    """Entries may be single addresses or CIDR ranges (e.g. a Docker network)."""
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return False
    for entry in ranges:
        try:
            if address in ipaddress.ip_network(entry, strict=False):
                return True
        except ValueError:
            continue
    return False


def get_client_ip(request):
    """
    Extracts client IP safely without blindly trusting unvalidated spoofed headers.
    Only honors HTTP_X_FORWARDED_FOR if the immediate peer (REMOTE_ADDR) is in TRUSTED_PROXIES.
    """
    remote_addr = request.META.get('REMOTE_ADDR', '')
    trusted_proxies = getattr(settings, 'TRUSTED_PROXIES', ['127.0.0.1', '::1'])
    x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')

    if x_forwarded_for and ip_in_ranges(remote_addr, trusted_proxies):
        # Proxies append the peer they saw, so only the right-hand side is trustworthy: anything further
        # left can be forged by the client to evade rate limits. Take the last hop that is not our proxy.
        for hop in reversed([p.strip() for p in x_forwarded_for.split(',') if p.strip()]):
            if not ip_in_ranges(hop, trusted_proxies):
                return hop

    return remote_addr or '127.0.0.1'


def is_campus_ip(ip: str) -> bool:
    return ip_in_ranges(ip, getattr(settings, 'CAMPUS_NETWORKS', []))


def ip_limit(ip: str, default: int) -> int:
    """Sign-in attempts allowed per address: `default` for the internet, CAMPUS_IP_LIMIT for the shared campus address."""
    return max(default, settings.CAMPUS_IP_LIMIT) if is_campus_ip(ip) else default
