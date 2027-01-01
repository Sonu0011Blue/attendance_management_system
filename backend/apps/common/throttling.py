from rest_framework.throttling import UserRateThrottle, AnonRateThrottle

from .client_ip import get_client_ip, is_campus_ip


class HeavyAggregationThrottle(UserRateThrottle):
    """
    NEW-06: Scoped rate throttle for compute-heavy attendance aggregation endpoints.
    Protects database CPU from automated polling loops and potential DoS.
    """
    scope = 'heavy_aggregation'


class ClientAnonRateThrottle(AnonRateThrottle):
    """
    Counts anonymous requests per real client address. The stock class keys on the raw X-Forwarded-For header, which a
    client can change on every request. The shared campus address is exempt: sign-in has its own limits per account.
    """

    def get_ident(self, request):
        return get_client_ip(request)

    def allow_request(self, request, view):
        return is_campus_ip(get_client_ip(request)) or super().allow_request(request, view)
