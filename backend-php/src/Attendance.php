<?php
declare(strict_types=1);

namespace Ams;

/** Rosters, marking, finalisation and offline sync. */
final class Attendance
{
    private const MODES = ['MODE_1_ALL_PRESENT', 'MODE_2_ALL_ABSENT'];

    /** @return array<string,mixed> */
    private static function session(int $id): array
    {
        return Db::row(
            'SELECT s.*, sub.code AS subject_code, sub.name AS subject_name, d.name AS division_name, f.full_name AS faculty_name,
                    r.name AS room_name, p.department_id AS division_department_id, i.default_attendance_status, i.name AS institution_name,
                    i.statutory_attendance_threshold AS institution_threshold
             FROM timetable_lecturesession s
             JOIN academics_subject sub ON sub.id = s.subject_id
             JOIN academics_division d ON d.id = s.division_id
             JOIN academics_semester sem ON sem.id = d.semester_id
             JOIN academics_program p ON p.id = sem.program_id
             JOIN accounts_user f ON f.id = s.faculty_id
             JOIN rooms_room r ON r.id = s.room_id
             LEFT JOIN institutions_institution i ON i.id = s.institution_id
             WHERE s.id = ?',
            [$id],
        ) ?? throw ApiError::notFound('Lecture session not found.');
    }

    /** RULE-ATT-003: labs list only the assigned batch. @param array<string,mixed> $session @return list<array<string,mixed>> */
    private static function students(array $session): array
    {
        $batch = trim((string) $session['batch']);
        return Db::rows(
            "SELECT * FROM students_student WHERE division_id = ? AND status = 'ACTIVE'" . ($batch === '' ? '' : ' AND batch = ?') . ' ORDER BY roll_number, id',
            $batch === '' ? [$session['division_id']] : [$session['division_id'], $batch],
        );
    }

    /** @return array<string,mixed> */
    private static function state(int $sessionId, bool $lock = false): array
    {
        $sql = 'SELECT * FROM attendance_attendancesessionstate WHERE session_id = ?' . ($lock ? Db::forUpdate() : '');
        $state = Db::row($sql, [$sessionId]);
        if ($state === null) {
            $now = Db::time();
            Db::exec(
                "INSERT INTO attendance_attendancesessionstate (session_id, status, mode, created_at, updated_at)
                 VALUES (?, 'DRAFT', 'MODE_1_ALL_PRESENT', ?, ?) ON CONFLICT (session_id) DO NOTHING",
                [$sessionId, $now, $now],
            );
            $state = Db::row($sql, [$sessionId]);
        }
        return $state;
    }

    /** @return array<int,array<string,mixed>> records keyed by student id */
    private static function records(int $sessionId): array
    {
        return array_column(Db::rows('SELECT student_id, id, status FROM attendance_attendancerecord WHERE session_id = ?', [$sessionId]), null, 'student_id');
    }

    /** @return array<string,mixed> */
    public static function roster(int $id): array
    {
        $user = Auth::user();
        $session = self::session($id);
        if (!Policy::canViewSession($user, $session)) {
            throw ApiError::denied('You are not authorized to view this session.');
        }
        $state = self::state($id);
        $records = self::records($id);
        $policy = $session['default_attendance_status'] ?? 'PRESENT';
        $default = $policy === 'ABSENT' || $state['mode'] === 'MODE_2_ALL_ABSENT' ? 'ABSENT' : ($policy === 'UNMARKED' ? 'UNMARKED' : 'PRESENT');
        $roster = array_map(function (array $s) use ($records, $default): array {
            $record = $records[(int) $s['id']] ?? null;
            return [
                'student_id' => (int) $s['id'], 'record_id' => $record['id'] ?? null, 'roll_number' => $s['roll_number'],
                'classroom_display' => mb_substr($s['prn'], -4) . ' — ' . $s['full_name'], 'last_4_prn' => mb_substr($s['prn'], -4),
                'full_name' => $s['full_name'], 'batch' => $s['batch'], 'status' => $record['status'] ?? $default, 'is_recorded' => $record !== null,
            ];
        }, self::students($session));
        $topic = Db::row('SELECT structured_topic, free_text_notes FROM timetable_lecturetopic WHERE session_id = ?', [$id]);
        return [
            'success' => true,
            'session' => [
                'id' => $id, 'session_date' => $session['session_date'], 'start_time' => substr($session['start_time'], 0, 5), 'end_time' => substr($session['end_time'], 0, 5),
                'subject_code' => $session['subject_code'], 'subject_name' => $session['subject_name'], 'division_name' => $session['division_name'],
                'faculty_name' => $session['faculty_name'], 'room_name' => $session['room_name'], 'session_type' => $session['session_type'],
                'status' => $session['status'], 'state' => $state['status'], 'mode' => $state['mode'], 'default_attendance_policy' => $policy,
                'is_new' => $records === [] && $state['status'] === 'DRAFT', 'recorded_count' => count($records), 'enrolled_count' => count($roster),
                'topic' => $topic ?? (object) [],
            ],
            'total_students' => count($roster),
            'roster' => $roster,
        ];
    }

    /** @return list<array{student_id:int,status:string}> */
    private static function readRecords(): array
    {
        $records = Request::body()['records'] ?? null;
        if (!is_array($records) || !array_is_list($records)) {
            throw ApiError::invalid('records: This field is required.', ['records' => ['This field is required.']]);
        }
        $clean = [];
        foreach ($records as $record) {
            $id = is_array($record) ? filter_var($record['student_id'] ?? null, FILTER_VALIDATE_INT) : false;
            $status = is_array($record) ? ($record['status'] ?? null) : null;
            if ($id === false || !in_array($status, ['PRESENT', 'ABSENT'], true)) {
                throw ApiError::invalid('records: Each item needs an integer student_id and a status of PRESENT or ABSENT.');
            }
            $clean[] = ['student_id' => $id, 'status' => $status];
        }
        return $clean;
    }

    private static function readMode(): string
    {
        $mode = Request::text('mode') ?: self::MODES[0];
        return in_array($mode, self::MODES, true) ? $mode : throw ApiError::invalid("mode: \"$mode\" is not a valid choice.");
    }

    private static function readFinalize(bool $default): bool
    {
        $value = Request::body()['finalize'] ?? $default;
        return filter_var($value, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE) ?? throw ApiError::invalid('finalize: Must be a valid boolean.');
    }

    private static function saveTopic(int $sessionId, string $topic, string $notes): void
    {
        if ($topic === '' && $notes === '') {
            return;
        }
        $now = Db::time();
        Db::exec(
            'INSERT INTO timetable_lecturetopic (session_id, structured_topic, free_text_notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (session_id) DO UPDATE SET structured_topic = excluded.structured_topic, free_text_notes = excluded.free_text_notes, updated_at = excluded.updated_at',
            [$sessionId, $topic, $notes, $now, $now],
        );
    }

    /**
     * Stores marks and moves the session state. Must run inside a transaction.
     * RULE-ATT-004: never guesses. Unmarked students block finalisation.
     *
     * @param array<string,mixed> $user
     * @param array<string,mixed> $session
     * @param list<array{student_id:int,status:string}> $records
     * @return array<string,mixed>
     */
    private static function record(array $user, array $session, array $records, string $mode, bool $finalize, string $ip): array
    {
        $id = (int) $session['id'];
        if ($session['status'] === 'CANCELLED') {
            throw ApiError::invalid('Cannot record attendance for a cancelled lecture session.');
        }
        $state = self::state($id, true);
        if ($state['status'] === 'FINALIZED') {
            throw new ApiError(409, 'USE_CORRECTION_WORKFLOW', 'Session is already finalized. Further edits require formal correction requests.');
        }
        $enrolled = array_flip(array_map(fn (array $s): int => (int) $s['id'], self::students($session)));
        $existing = self::records($id);
        $seen = $changed = [];
        foreach ($records as ['student_id' => $studentId, 'status' => $status]) {
            if (isset($seen[$studentId])) {
                throw ApiError::invalid("Duplicate student ID $studentId detected in submission payload.");
            }
            if (!isset($enrolled[$studentId])) {
                throw ApiError::invalid("Student ID $studentId is not an active student enrolled in division '{$session['division_name']}'. Cross-division or un-enrolled attendance marking is strictly rejected.");
            }
            $seen[$studentId] = true;
            $previous = $existing[$studentId]['status'] ?? null;
            if ($previous !== $status) {
                $changed[] = ['student_id' => $studentId, 'old_status' => $previous, 'new_status' => $status];
            }
            $now = Db::time();
            Db::exec(
                'INSERT INTO attendance_attendancerecord (session_id, student_id, status, marked_by_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
                 ON CONFLICT (session_id, student_id) DO UPDATE SET status = excluded.status, marked_by_id = excluded.marked_by_id, updated_at = excluded.updated_at',
                [$id, $studentId, $status, $user['id'], $now, $now],
            );
        }
        $total = (int) Db::value('SELECT COUNT(*) FROM attendance_attendancerecord WHERE session_id = ?', [$id]);
        $unmarked = count(array_diff_key($enrolled, self::records($id)));
        $audit = ['total_marked' => $total, 'mode' => $mode, 'changed_records' => $changed];

        if (!$finalize) {
            self::setState($state, 'DRAFT', $mode);
            Audit::log($user, 'SESSION_DRAFT_SAVE', 'AttendanceSessionState', $id, ['status' => $state['status']], ['status' => 'DRAFT'] + $audit, "Primary roster attendance saved as draft for session $id", $ip);
        } elseif ($unmarked > 0) {
            self::setState($state, 'INCOMPLETE_RECORDS', $mode);
            return [
                'success' => false, 'code' => 'INCOMPLETE_RECORDS', 'unmarked_count' => $unmarked, 'recorded_count' => $total,
                'message' => "Cannot finalize session: $unmarked student(s) remain unmarked. System will not guess attendance.",
            ];
        } else {
            self::setState($state, 'FINALIZED', $mode, (int) $user['id']);
            Db::exec("UPDATE timetable_lecturesession SET status = 'CONDUCTED', updated_at = ? WHERE id = ?", [Db::time(), $id]);
            Audit::log($user, 'SESSION_FINALIZATION', 'AttendanceSessionState', $id, ['status' => $state['status']], ['status' => 'FINALIZED'] + $audit, "Primary roster attendance finalized for session $id", $ip);
        }
        return [
            'success' => true, 'state' => $finalize ? 'FINALIZED' : 'DRAFT', 'total_marked' => $total, 'unmarked_count' => $unmarked,
            'message' => $finalize ? 'Attendance successfully synchronized.' : 'Attendance draft saved.',
        ];
    }

    /** @param array<string,mixed> $state */
    private static function setState(array $state, string $status, string $mode, ?int $finalizedBy = null): void
    {
        Db::exec(
            'UPDATE attendance_attendancesessionstate SET status = ?, mode = ?, finalized_by_id = ?, finalized_at = ?, updated_at = ? WHERE id = ?',
            [$status, $mode, $finalizedBy, $finalizedBy === null ? null : Db::time(), Db::time(), $state['id']],
        );
    }

    /** @return array<string,mixed> */
    public static function submit(int $id): array
    {
        $user = Auth::user();
        $session = self::session($id);
        if (!Policy::canWriteAttendance($user, $session)) {
            throw ApiError::denied('You are not authorized to mark attendance for this session.');
        }
        $records = self::readRecords();
        $mode = self::readMode();
        $finalize = self::readFinalize(false);
        $topic = Request::text('structured_topic', false, 255);
        $notes = Request::text('free_text_notes');
        $result = Db::transaction(function () use ($user, $session, $records, $mode, $finalize, $topic, $notes, $id): array {
            $outcome = self::record($user, $session, $records, $mode, $finalize, Request::clientIp());
            self::saveTopic($id, $topic, $notes);
            return $outcome;
        });
        if (!$result['success']) {
            throw new ApiError(400, $result['code'], $result['message'], ['unmarked_count' => $result['unmarked_count'], 'recorded_count' => $result['recorded_count']]);
        }
        if ($finalize) {
            self::evaluateThresholds($session);
        }
        unset($result['message']);
        return $result;
    }

    /** RULE-SYNC-001/002: at-most-once offline submission. @return array<string,mixed> */
    public static function sync(): array
    {
        $user = Auth::user();
        $key = strtolower(Request::text('idempotency_key', true, 36));
        if (!preg_match('/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/', $key)) {
            throw ApiError::invalid('idempotency_key: Must be a valid UUID.');
        }
        $sessionId = filter_var(Request::body()['session_id'] ?? null, FILTER_VALIDATE_INT);
        if ($sessionId === false) {
            throw ApiError::invalid('session_id: A valid integer is required.');
        }
        $records = self::readRecords();
        $mode = self::readMode();
        $finalize = self::readFinalize(true);
        $topic = Request::text('structured_topic', false, 255);
        $notes = Request::text('free_text_notes');

        try {
            $session = self::session($sessionId);
        } catch (ApiError) {
            throw ApiError::invalid('Target lecture session does not exist.');
        }
        if (!Policy::canWriteAttendance($user, $session)) {
            throw ApiError::denied('You are not authorized to sync attendance for this session.');
        }
        $hash = self::payloadHash($sessionId, $records, $mode, $finalize, $topic, $notes);
        if (($replay = self::replay($user, $key, $hash)) !== null) {
            return $replay;
        }
        if ($session['status'] === 'CANCELLED') {
            throw self::conflict('Conflict: This lecture session has been cancelled and cannot accept attendance.', [
                'session_id' => $sessionId, 'status' => 'CANCELLED', 'conflict_type' => 'SESSION_CANCELLED',
                'cancellation_reason' => $session['cancellation_reason'], 'resolution_path' => 'DISCARD_DRAFT',
            ]);
        }
        try {
            $response = Db::transaction(function () use ($user, $session, $sessionId, $records, $mode, $finalize, $topic, $notes, $key, $hash): array {
                // Locks the session state first, so two devices cannot both pass the finalised check.
                $state = self::state($sessionId, true);
                if ($state['status'] === 'FINALIZED') {
                    throw self::conflict('Conflict: This session has already been finalized and locked on the server.', [
                        'session_id' => $sessionId, 'status' => 'FINALIZED', 'conflict_type' => 'ALREADY_FINALIZED', 'finalized_at' => $state['finalized_at'],
                        'finalized_by' => Db::value('SELECT full_name FROM accounts_user WHERE id = ?', [$state['finalized_by_id']]) ?? 'Another faculty or administrator',
                        'resolution_path' => 'FORMAL_CORRECTION',
                    ]);
                }
                self::saveTopic($sessionId, $topic, $notes);
                $result = self::record($user, $session, $records, $mode, $finalize, '');
                $response = [
                    'success' => $result['success'], 'idempotency_key' => $key, 'session_id' => $sessionId, 'state' => $result['state'] ?? null,
                    'total_marked' => $result['total_marked'] ?? 0, 'unmarked_count' => $result['unmarked_count'],
                    'message' => $result['success'] ? 'Attendance successfully synchronized.' : $result['message'],
                ];
                Audit::log($user, 'SYNC_ATTENDANCE', 'LectureSession', $sessionId, [], ['idempotency_key' => $key, 'records_count' => count($records), 'finalize' => $finalize], 'Offline synchronization ingestion');
                $now = Db::time();
                Db::insert('synchronization_syncidempotencylog', [
                    'idempotency_key' => Db::uuid($key), 'user_id' => $user['id'], 'session_id' => $sessionId, 'status' => $result['success'] ? 'SUCCESS' : 'CONFLICT',
                    'response_payload' => json_encode($response + ['_request_hash' => $hash]), 'created_at' => $now, 'updated_at' => $now,
                ], null);
                return $response;
            });
        } catch (\Throwable $e) {
            // The same operation may have been completed by a parallel request while this one waited for the lock.
            $raced = $e instanceof ApiError ? $e->errorCode === 'SYNC_CONFLICT' : $e instanceof \PDOException && Db::isUniqueViolation($e);
            if ($raced && ($replay = self::replay($user, $key, $hash)) !== null) {
                return $replay;
            }
            throw $e;
        }
        if ($response['state'] === 'FINALIZED') {
            self::evaluateThresholds($session);
        }
        return $response;
    }

    /** @param array<string,mixed> $details */
    private static function conflict(string $message, array $details): ApiError
    {
        return new ApiError(409, 'SYNC_CONFLICT', $message, ['details' => $details]);
    }

    /** @param array<string,mixed> $user @return array<string,mixed>|null */
    private static function replay(array $user, string $key, string $hash): ?array
    {
        $log = Db::row('SELECT user_id, response_payload FROM synchronization_syncidempotencylog WHERE idempotency_key = ?', [Db::uuid($key)]);
        if ($log === null) {
            return null;
        }
        if ((int) $log['user_id'] !== (int) $user['id']) {
            throw ApiError::denied('You are not authorized to access this idempotency operation.');
        }
        $payload = json_decode($log['response_payload'], true);
        if (isset($payload['_request_hash']) && !hash_equals($payload['_request_hash'], $hash)) {
            throw self::conflict('Idempotency Conflict: An operation with this idempotency key already exists with a different payload.', [
                'idempotency_key' => $key, 'code' => 'IDEMPOTENCY_PAYLOAD_MISMATCH',
            ]);
        }
        unset($payload['_request_hash']);
        return $payload;
    }

    /**
     * Same digest as Django's, so a retry is recognised even if the backend was switched in between.
     * @param list<array{student_id:int,status:string}> $records
     */
    private static function payloadHash(int $sessionId, array $records, string $mode, bool $finalize, string $topic, string $notes): string
    {
        usort($records, fn (array $a, array $b): int => strcmp((string) $a['student_id'], (string) $b['student_id']));
        // Python's json.dumps: sorted keys, ", " and ": " separators, non-ASCII escaped, slashes untouched.
        $string = fn (string $v): string => json_encode($v, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $items = array_map(fn (array $r): string => '{"status": "' . $r['status'] . '", "student_id": ' . $r['student_id'] . '}', $records);
        return hash('sha256', sprintf(
            '{"finalize": %s, "free_text_notes": %s, "mode": "%s", "records": [%s], "session_id": %d, "structured_topic": %s}',
            $finalize ? 'true' : 'false', $string($notes), $mode, implode(', ', $items), $sessionId, $string($topic),
        ));
    }

    /** @return array<string,mixed> */
    public static function initialize(int $id): array
    {
        $user = Auth::user();
        $session = self::session($id);
        if (!Policy::canWriteAttendance($user, $session)) {
            throw ApiError::denied('You are not authorized to initialize attendance for this session.');
        }
        if ($session['status'] === 'CANCELLED') {
            throw new ApiError(400, 'INITIALIZATION_FAILED', 'Cannot initialize attendance for a cancelled lecture session.');
        }
        $requested = Request::text('mode');
        $policy = $session['default_attendance_status'] ?? 'PRESENT';
        $choice = $requested !== '' ? $requested : ['ABSENT' => self::MODES[1], 'UNMARKED' => 'UNMARKED'][$policy] ?? self::MODES[0];
        $status = $choice === self::MODES[1] ? 'ABSENT' : ($choice === 'UNMARKED' ? null : 'PRESENT');
        $mode = $status === 'ABSENT' ? self::MODES[1] : self::MODES[0];
        $data = Db::transaction(function () use ($user, $session, $id, $status, $mode, $policy): array {
            $state = self::state($id, true);
            if ($state['status'] === 'FINALIZED') {
                throw new ApiError(409, 'USE_CORRECTION_WORKFLOW', 'Session is already finalized. Cannot reinitialize finalized attendance.');
            }
            $existing = self::records($id);
            $students = self::students($session);
            $created = 0;
            foreach ($students as $s) {
                if ($status !== null && !isset($existing[(int) $s['id']])) {
                    $now = Db::time();
                    Db::insert('attendance_attendancerecord', ['session_id' => $id, 'student_id' => $s['id'], 'status' => $status, 'marked_by_id' => $user['id'], 'created_at' => $now, 'updated_at' => $now]);
                    $created++;
                }
            }
            Db::exec('UPDATE attendance_attendancesessionstate SET mode = ?, updated_at = ? WHERE id = ?', [$mode, Db::time(), $state['id']]);
            return [
                'success' => true, 'session_id' => $id, 'total_enrolled' => count($students), 'initialized_count' => $created,
                'existing_count' => count($existing), 'is_new' => $existing === [], 'policy' => $policy, 'initial_status' => $status,
            ];
        });
        return ['success' => true, 'data' => $data];
    }

    /** @return array<string,mixed> */
    public static function reconcile(int $id): array
    {
        $session = self::session($id);
        if (!Policy::canViewSession(Auth::user(), $session)) {
            throw ApiError::denied('You are not authorized to inspect this session.');
        }
        $state = Db::row('SELECT * FROM attendance_attendancesessionstate WHERE session_id = ?', [$id]);
        $students = self::students($session);
        $statuses = array_count_values(array_column(self::records($id), 'status'));
        $status = $state['status'] ?? ($session['status'] === 'CONDUCTED' ? 'CONDUCTED' : 'DRAFT');
        return [
            'success' => true, 'session_id' => $id, 'status' => $status, 'is_finalized' => $status === 'FINALIZED' || $session['status'] === 'CONDUCTED',
            'mode' => $state['mode'] ?? self::MODES[0], 'total_students' => count($students), 'recorded_count' => array_sum($statuses),
            'present_count' => $statuses['PRESENT'] ?? 0, 'absent_count' => $statuses['ABSENT'] ?? 0,
            'unmarked_count' => max(0, count($students) - array_sum($statuses)),
            'finalized_at' => Db::isoUtc($state['finalized_at'] ?? null), 'last_updated_at' => Db::isoUtc($state['updated_at'] ?? $session['updated_at']),
        ];
    }

    /** @return array<string,mixed> */
    public static function studentMetrics(int $id): array
    {
        $user = Auth::user();
        $student = Db::row(
            'SELECT s.*, p.department_id, i.statutory_attendance_threshold AS institution_threshold FROM students_student s
             LEFT JOIN academics_division d ON d.id = s.division_id LEFT JOIN academics_semester sem ON sem.id = d.semester_id
             LEFT JOIN academics_program p ON p.id = sem.program_id LEFT JOIN institutions_institution i ON i.id = s.institution_id WHERE s.id = ?',
            [$id],
        ) ?? throw ApiError::notFound('Student not found.');
        if (!Policy::canViewStudent($user, $student)) {
            throw ApiError::denied('You are not authorized to view attendance metrics for this student.');
        }
        $subject = Request::query('subject_id');
        $threshold = Request::query('threshold');
        if (($subject !== '' && !ctype_digit($subject)) || ($threshold !== '' && !is_numeric($threshold))) {
            throw ApiError::invalid('subject_id and threshold must be numeric.');
        }
        $metrics = Metrics::forStudents([$student], $subject === '' ? null : (int) $subject, $threshold === '' ? null : (float) $threshold)[$id];
        return ['success' => true, 'metrics' => $metrics + [
            'roll_number' => $student['roll_number'], 'classroom_display' => mb_substr($student['prn'], -4) . ' — ' . $student['full_name'],
            'full_name' => $student['full_name'], 'official_email' => $student['official_email'],
        ]];
    }

    /**
     * Queues a warning when a student drops below the statutory threshold, at most once per cooldown.
     * Runs after the marks are committed: a failure here must never undo or misreport a saved register.
     * @param array<string,mixed> $session
     */
    private static function evaluateThresholds(array $session): void
    {
        try {
            Db::transaction(fn () => self::queueWarnings($session));
        } catch (\Throwable $e) {
            error_log("Threshold evaluation failed for session {$session['id']}: " . $e->getMessage());
        }
    }

    /** @param array<string,mixed> $session */
    private static function queueWarnings(array $session): void
    {
        $limit = (float) ($session['institution_threshold'] ?? Config::get('STATUTORY_ATTENDANCE_THRESHOLD', '75'));
        $students = Db::rows("SELECT * FROM students_student WHERE division_id = ? AND status = 'ACTIVE'", [$session['division_id']]);
        $metrics = Metrics::forStudents($students, (int) $session['subject_id'], $limit);
        $cooldown = Db::parse(Db::time('-' . (int) Config::get('NOTIFICATION_COOLDOWN_DAYS', '7') . ' days'));
        $states = array_column(Db::rows('SELECT * FROM notifications_notificationstate WHERE subject_id = ?', [$session['subject_id']]), null, 'student_id');
        $code = $session['subject_code'];
        foreach ($students as $s) {
            $m = $metrics[(int) $s['id']];
            if ($m['total_conducted'] === 0) {
                continue;
            }
            $pct = $m['overall_percentage'];
            $shown = floor($pct) === $pct ? sprintf('%.1f', $pct) : (string) $pct;
            $low = $m['is_deficient'];
            $state = $states[(int) $s['id']] ?? ['is_currently_deficient' => false, 'first_notified_at' => null, 'last_reminded_at' => null, 'reminder_count' => 0];
            $now = Db::time();
            $count = (int) $state['reminder_count'];
            $subject = null;
            if (!$low) {
                if ($state['is_currently_deficient']) {
                    [$count, $state['first_notified_at'], $state['last_reminded_at']] = [0, null, null];
                }
            } elseif (!$state['is_currently_deficient']) {
                [$count, $state['first_notified_at'], $state['last_reminded_at']] = [1, $now, $now];
                $subject = sprintf('ATTENDANCE WARNING: %s Attendance Below %.1f%% (%s%%)', $code, $limit, $shown);
            } elseif ($state['last_reminded_at'] !== null && Db::parse($state['last_reminded_at']) <= $cooldown) {
                $count++;
                $state['last_reminded_at'] = $now;
                $subject = "REPEAT ATTENDANCE WARNING #$count: $code ($shown%)";
            }
            Db::exec(
                'INSERT INTO notifications_notificationstate (student_id, subject_id, is_currently_deficient, last_percentage, first_notified_at, last_reminded_at, reminder_count, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (student_id, subject_id) DO UPDATE SET is_currently_deficient = excluded.is_currently_deficient, last_percentage = excluded.last_percentage,
                 first_notified_at = excluded.first_notified_at, last_reminded_at = excluded.last_reminded_at, reminder_count = excluded.reminder_count, updated_at = excluded.updated_at',
                [$s['id'], $session['subject_id'], $low, $pct, $state['first_notified_at'], $state['last_reminded_at'], $count, $now, $now],
            );
            if ($subject !== null) {
                Db::insert('notifications_notificationoutbox', [
                    'recipient_email' => $s['official_email'], 'student_id' => $s['id'], 'subject_line' => $subject,
                    'body_text' => 'Dear ' . $s['full_name'] . ' (' . mb_substr($s['prn'], -4) . ' — ' . $s['full_name'] . "),\n\n"
                        . 'This is an official institutional notice from ' . ($session['institution_name'] ?? 'College Attendance Cell') . ".\n"
                        . "Your current attendance in '{$session['subject_name']} ($code)' is $shown%, which has fallen below the statutory minimum requirement of " . sprintf('%.2f', $limit) . "%.\n\n"
                        . "Details:\n  - Lectures Conducted: {$m['total_conducted']}\n  - Lectures Attended:  {$m['total_attended']}\n  - Shortfall:          {$m['total_absent']} missed lecture(s)\n\n"
                        . "Please contact your subject faculty and attend all upcoming sessions to prevent academic debarment.\n\nOffice of Academic Affairs",
                    'notification_type' => 'THRESHOLD_75_WARNING', 'status' => 'PENDING', 'retry_count' => 0, 'error_message' => '',
                    'is_simulated' => false, 'provider_name' => '', 'created_at' => $now, 'updated_at' => $now,
                ]);
            }
        }
    }
}
