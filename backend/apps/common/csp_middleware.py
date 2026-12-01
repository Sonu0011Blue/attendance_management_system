class ContentSecurityPolicyMiddleware:
    """
    R3.6 / B5: Attaches a strict Content-Security-Policy header to HTTP responses.
    """

    DEFAULT_POLICY = (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: blob:; "
        "font-src 'self' data:; "
        "connect-src 'self'; "
        "frame-ancestors 'none'; "
        "base-uri 'self'; "
        "form-action 'self'"
    )

    DOCS_POLICY = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
        "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
        "img-src 'self' data: blob:; "
        "font-src 'self' data:; "
        "connect-src 'self'; "
        "frame-ancestors 'none'"
    )

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if 'Content-Security-Policy' not in response:
            if request.path.startswith('/api/v1/docs') or request.path.startswith('/api/v1/redoc'):
                response['Content-Security-Policy'] = self.DOCS_POLICY
            else:
                response['Content-Security-Policy'] = self.DEFAULT_POLICY
        return response
