<?php
declare(strict_types=1);

use Ams\{ApiError, Attendance, Auth, Catalog, Config, Db};

ini_set('display_errors', '0');
ini_set('log_errors', '1');
ini_set('serialize_precision', '-1');

spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class, 'Ams\\')) {
        require __DIR__ . '/../src/' . substr($class, 4) . '.php';
    }
});

$routes = [
    'GET health/' => fn () => ['status' => Db::value('SELECT 1') ? 'healthy' : 'unhealthy', 'database' => 'connected', 'service' => 'ams-backend-php'],
    'POST auth/otp/request/' => Auth::requestOtp(...),
    'POST auth/otp/verify/' => Auth::verifyOtp(...),
    'POST auth/authenticator/start/' => Auth::startAuthenticator(...),
    'POST auth/mfa/verify/' => Auth::verifyMfa(...),
    'GET auth/me/' => fn () => ['success' => true, 'user' => Auth::present(Auth::user())],
    'POST auth/logout/' => Auth::logout(...),
    'POST auth/logout-all/' => Auth::logoutAll(...),
    'GET institutions/public/current/' => Catalog::institution(...),
    'GET timetable/sessions/' => fn () => Catalog::sessions(),
    'GET timetable/sessions/{id}/' => Catalog::sessions(...),
    'GET timetable/slots/' => Catalog::slots(...),
    'GET rooms/rooms/' => fn () => Catalog::resource('rooms'),
    'GET students/records/' => Catalog::students(...),
    'GET attendance/sessions/{id}/roster/' => Attendance::roster(...),
    'POST attendance/sessions/{id}/submit/' => Attendance::submit(...),
    'POST attendance/sessions/{id}/initialize/' => Attendance::initialize(...),
    'GET attendance/sessions/{id}/reconcile/' => Attendance::reconcile(...),
    'GET attendance/students/{id}/metrics/' => Attendance::studentMetrics(...),
    'POST sync/attendance/' => Attendance::sync(...),
    'GET notifications/' => Catalog::notifications(...),
    'POST notifications/read-all/' => fn () => Catalog::markRead(),
    'POST notifications/{id}/read/' => Catalog::markRead(...),
];
foreach (['departments', 'programs', 'academic-years', 'semesters', 'divisions', 'subjects', 'time-slots'] as $resource) {
    $routes["GET academics/$resource/"] = fn () => Catalog::resource($resource);
}

header('Content-Type: application/json');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
header_remove('X-Powered-By');

try {
    Config::assertSafe();
    $path = (string) parse_url((string) $_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $path = str_starts_with($path, '/api/v1/') ? substr($path, 8) : throw ApiError::notFound();
    $method = $_SERVER['REQUEST_METHOD'];
    $handler = null;
    $known = false;
    foreach ($routes as $route => $candidate) {
        [$verb, $pattern] = explode(' ', $route, 2);
        if (preg_match('#^' . str_replace('{id}', '(\d{1,18})', $pattern) . '$#', $path, $match)) {
            $known = true;
            if ($verb === $method || ($verb === 'GET' && $method === 'HEAD')) {
                $handler = fn () => $candidate(...array_map(intval(...), array_slice($match, 1)));
                break;
            }
        }
    }
    if ($handler === null) {
        throw $known
            ? new ApiError(405, 'METHOD_NOT_ALLOWED', "Method \"$method\" not allowed.")
            : new ApiError(501, 'NOT_IMPLEMENTED', 'This endpoint is not available in the PHP backend. See backend-php/README.md.');
    }
    $body = $handler();
} catch (ApiError $e) {
    http_response_code($e->status);
    if ($e->status === 401) {
        header('WWW-Authenticate: Bearer');
    }
    $body = $e->body();
} catch (Throwable $e) {
    $incident = 'INC-' . gmdate('Ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
    error_log("[INCIDENT: $incident] " . $e);
    http_response_code(500);
    $body = (new ApiError(500, 'INTERNAL_SERVER_ERROR', "An unexpected internal server error occurred. Please quote incident ID $incident to support.", ['incident_id' => $incident]))->body();
}
echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION | JSON_INVALID_UTF8_SUBSTITUTE);
