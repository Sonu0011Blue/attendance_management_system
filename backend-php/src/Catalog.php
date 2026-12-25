<?php
declare(strict_types=1);

namespace Ams;

/** Read-only lists: timetable, academic structure, rooms, students, branding and notifications. */
final class Catalog
{
    private const DEPT_JOINS = '
        JOIN academics_subject sub ON sub.id = t.subject_id
        LEFT JOIN academics_department sd ON sd.id = sub.department_id
        JOIN academics_division d ON d.id = t.division_id
        JOIN academics_semester sem ON sem.id = d.semester_id
        JOIN academics_program p ON p.id = sem.program_id
        JOIN academics_department pd ON pd.id = p.department_id
        JOIN academics_academicyear ay ON ay.id = sem.academic_year_id
        JOIN accounts_user f ON f.id = t.faculty_id
        JOIN rooms_room r ON r.id = t.room_id
        LEFT JOIN faculty_facultyassignment fa ON fa.id = t.assignment_id
        LEFT JOIN academics_department ad ON ad.id = fa.department_id';
    private const DEPT_COLUMNS = '
        sub.code AS subject_code, sub.name AS subject_name, d.name AS division_name, f.full_name AS faculty_name, r.name AS room_name,
        COALESCE(ad.id, sd.id, pd.id) AS x_department_id, COALESCE(ad.name, sd.name, pd.name) AS department_name, COALESCE(ad.code, sd.code, pd.code) AS department_code,
        p.name AS program_name, p.code AS program_code, ay.name AS academic_year_name, sem.semester_number, sem.term_type AS academic_term';
    private const SEMESTER_INFO = "sp.code || ' - Sem ' || sem.semester_number || ' (' || ay.name || ')'";
    private const BOOLEANS = ['is_active', 'is_break', 'is_current', 'is_read', 'is_resolved'];

    /** @param list<mixed> $params @param callable(list<array<string,mixed>>):list<array<string,mixed>> $present @return array<string,mixed> */
    private static function page(string $columns, string $from, array $params, string $order, callable $present): array
    {
        $size = Request::query('page_size');
        $size = ctype_digit($size) && (int) $size > 0 ? min(200, (int) $size) : 50;
        $total = (int) Db::value("SELECT COUNT(*) FROM $from", $params);
        $pages = max(1, (int) ceil($total / $size));
        $page = Request::query('page') ?: '1';
        if (!ctype_digit($page) || (int) $page < 1 || (int) $page > $pages) {
            throw ApiError::notFound('Invalid page.');
        }
        $page = (int) $page;
        $link = fn (int $n): string => (Config::debug() ? 'http' : 'https') . '://' . Request::header('Host') . strtok((string) $_SERVER['REQUEST_URI'], '?') . '?' . http_build_query(['page' => $n] + $_GET);
        return [
            'success' => true, 'count' => $total, 'total_pages' => $pages, 'current_page' => $page,
            'next' => $page < $pages ? $link($page + 1) : null, 'previous' => $page > 1 ? $link($page - 1) : null,
            'results' => $present(Db::rows("SELECT $columns FROM $from ORDER BY $order LIMIT ? OFFSET ?", [...$params, $size, ($page - 1) * $size])),
        ];
    }

    /** Database row to API shape: foreign keys lose `_id`, timestamps become ISO, flags become booleans. @param array<string,mixed> $row @return array<string,mixed> */
    private static function shape(array $row): array
    {
        $out = [];
        foreach ($row as $key => $value) {
            if (in_array($key, self::BOOLEANS, true)) {
                $value = (bool) $value;
            } elseif (in_array($key, ['created_at', 'updated_at', 'cancelled_at', 'read_at', 'resolved_at'], true)) {
                $value = Db::iso($value);
            } elseif ($key === 'facilities' && is_string($value)) {
                $value = json_decode($value, true) ?? $value;
            }
            $out[str_ends_with($key, '_id') && !in_array($key, ['resource_id'], true) ? substr($key, 0, -3) : $key] = $value;
        }
        return $out;
    }

    /** @return array<string,mixed> */
    public static function resource(string $name): array
    {
        $user = Auth::user();
        [$columns, $from, $tenant, $order] = match ($name) {
            'departments' => ['t.*', 'academics_department t', 't.institution_id', 't.name, t.id'],
            'programs' => ['t.*, dep.name AS department_name', 'academics_program t JOIN academics_department dep ON dep.id = t.department_id', 'dep.institution_id', 't.name, t.id'],
            'academic-years' => ['t.*', 'academics_academicyear t', 't.institution_id', 't.start_date DESC, t.id'],
            'semesters' => ['t.*, p.name AS program_name, ay.name AS academic_year_name', 'academics_semester t JOIN academics_program p ON p.id = t.program_id JOIN academics_department dep ON dep.id = p.department_id JOIN academics_academicyear ay ON ay.id = t.academic_year_id', 'ay.institution_id', 'dep.name, p.name, t.semester_number, t.id'],
            'divisions' => ['t.*, ' . self::SEMESTER_INFO . ' AS semester_info', 'academics_division t JOIN academics_semester sem ON sem.id = t.semester_id JOIN academics_program sp ON sp.id = sem.program_id JOIN academics_academicyear ay ON ay.id = sem.academic_year_id', 'ay.institution_id', 't.name, t.id'],
            'subjects' => ['t.*, dep.name AS department_name, ' . self::SEMESTER_INFO . ' AS semester_info', 'academics_subject t JOIN academics_department dep ON dep.id = t.department_id JOIN academics_semester sem ON sem.id = t.semester_id JOIN academics_program sp ON sp.id = sem.program_id JOIN academics_academicyear ay ON ay.id = sem.academic_year_id', 't.institution_id', 't.name, t.id'],
            'time-slots' => ['t.*', 'academics_timeslotdefinition t', 't.institution_id', 't.slot_number, t.start_time, t.id'],
            'rooms' => ['t.*', 'rooms_room t', 't.institution_id', 't.name, t.id'],
        };
        [$where, $params] = Policy::tenant($user, $tenant);
        return self::page($columns, "$from WHERE $where", $params, $order, fn (array $rows): array => array_map(self::shape(...), $rows));
    }

    /** @param array<string,mixed> $row @return array<string,mixed> */
    private static function timetableRow(array $row): array
    {
        $level = [1 => 'First Year', 'Second Year', 'Third Year', 'Final Year'];
        $year = intdiv((int) $row['semester_number'] + 1, 2);
        $department = $row['x_department_id'];
        unset($row['x_department_id']);
        return self::shape($row) + ['department_id' => $department, 'academic_year_level' => $level[$year] ?? "Year $year"];
    }

    /** @return array<string,mixed> */
    public static function slots(): array
    {
        $user = Auth::user();
        [$where, $params] = Policy::tenant($user, 't.institution_id');
        if ($user['role'] === 'FACULTY') {
            $where .= ' AND t.faculty_id = ?';
            $params[] = $user['id'];
        }
        return self::page('t.*, ' . self::DEPT_COLUMNS, 'timetable_timetableslot t ' . self::DEPT_JOINS . " WHERE $where", $params, 't.day_of_week, t.start_time, t.id', fn (array $rows): array => array_map(self::timetableRow(...), $rows));
    }

    /** @return array<string,mixed> */
    public static function sessions(?int $id = null): array
    {
        $user = Auth::user();
        [$where, $params] = Policy::tenant($user, 't.institution_id');
        if ($user['role'] === 'FACULTY' && $id === null) {
            $where .= ' AND t.faculty_id = ?';
            $params[] = $user['id'];
        }
        $columns = 't.*, ' . self::DEPT_COLUMNS . ', st.status AS session_state, tl.id AS topic_pk, tl.structured_topic, tl.free_text_notes, tl.created_at AS topic_created, tl.updated_at AS topic_updated';
        $from = 'timetable_lecturesession t ' . self::DEPT_JOINS . ' LEFT JOIN attendance_attendancesessionstate st ON st.session_id = t.id LEFT JOIN timetable_lecturetopic tl ON tl.session_id = t.id WHERE ' . $where;
        $present = fn (array $rows): array => array_map(function (array $row): array {
            $topic = $row['topic_pk'] === null ? null : [
                'id' => $row['topic_pk'], 'structured_topic' => $row['structured_topic'], 'free_text_notes' => $row['free_text_notes'],
                'created_at' => Db::iso($row['topic_created']), 'updated_at' => Db::iso($row['topic_updated']),
            ];
            unset($row['topic_pk'], $row['structured_topic'], $row['free_text_notes'], $row['topic_created'], $row['topic_updated']);
            return ['session_state' => $row['session_state'] ?? 'DRAFT', 'topic_log' => $topic, 'cancelled_by' => $row['cancelled_by_id'], 'rescheduled_from' => $row['rescheduled_from_id']] + self::timetableRow($row);
        }, $rows);
        if ($id === null) {
            return self::page($columns, $from, $params, 't.session_date, t.start_time, t.id', $present);
        }
        $row = Db::row("SELECT $columns FROM $from AND t.id = ?", [...$params, $id]) ?? throw ApiError::notFound();
        if ($user['role'] === 'FACULTY' && (int) $row['faculty_id'] !== (int) $user['id']) {
            throw ApiError::denied('You are not assigned to this session.');
        }
        return $present([$row])[0];
    }

    /** @return array<string,mixed> */
    public static function students(): array
    {
        $user = Auth::user();
        [$where, $params] = Policy::tenant($user, 't.institution_id');
        $faculty = $user['role'] === 'FACULTY';
        if ($faculty) {
            $ids = array_map(intval(...), array_column(Db::rows(
                'SELECT division_id FROM faculty_facultyassignment WHERE faculty_id = ? UNION SELECT division_id FROM timetable_lecturesession WHERE faculty_id = ? UNION SELECT division_id FROM timetable_timetableslot WHERE faculty_id = ?',
                [$user['id'], $user['id'], $user['id']],
            ), 'division_id'));
            $where .= $ids === [] ? ' AND p.department_id = ?' : ' AND t.division_id IN (' . Db::marks($ids) . ')';
            array_push($params, ...($ids === [] ? [$user['department_id']] : $ids));
        } elseif ($user['role'] === 'HOD' && $user['department_id'] !== null) {
            $where .= ' AND p.department_id = ?';
            $params[] = $user['department_id'];
        }
        $add = function (string $condition, array $values) use (&$where, &$params): void {
            $where .= " AND $condition";
            array_push($params, ...$values);
        };
        $query = fn (string ...$names): string => array_values(array_filter(array_map(Request::query(...), $names), fn (string $v): bool => $v !== ''))[0] ?? '';
        foreach ([['department', 'p.department_id', 'dep.code'], ['program', 'p.id', 'p.code'], ['academic_year', 'ay.id', 'ay.name'], ['division', 't.division_id', 'd.name']] as [$name, $key, $label]) {
            if (($value = $query($name, "{$name}_id")) !== '') {
                ctype_digit($value) ? $add("$key = ?", [(int) $value]) : $add("LOWER($label) = LOWER(?)", [$value]);
            }
        }
        if (ctype_digit($value = $query('semester', 'semester_id'))) {
            $add('(sem.id = ? OR sem.semester_number = ?)', [(int) $value, (int) $value]);
        }
        if (ctype_digit($value = $query('year_of_study'))) {
            $add('sem.semester_number IN (?, ?)', [(int) $value * 2 - 1, (int) $value * 2]);
        }
        foreach (['batch', 'status'] as $name) {
            if (($value = $query($name)) !== '' && strtoupper($value) !== 'ALL') {
                $add("LOWER(t.$name) = LOWER(?)", [$value]);
            }
        }
        if (($value = $query('q', 'search')) !== '') {
            $like = '%' . strtr(mb_strtolower($value), ['!' => '!!', '%' => '!%', '_' => '!_']) . '%';
            $add('(' . implode(' OR ', array_map(fn (string $c): string => "LOWER(t.$c) LIKE ? ESCAPE '!'", ['roll_number', 'full_name', 'prn', 'official_email'])) . ')', [$like, $like, $like, $like]);
        }
        $from = "students_student t LEFT JOIN academics_division d ON d.id = t.division_id LEFT JOIN academics_semester sem ON sem.id = d.semester_id
                 LEFT JOIN academics_program p ON p.id = sem.program_id LEFT JOIN academics_department dep ON dep.id = p.department_id
                 LEFT JOIN academics_academicyear ay ON ay.id = sem.academic_year_id LEFT JOIN institutions_institution i ON i.id = t.institution_id WHERE $where";
        $columns = 't.*, i.statutory_attendance_threshold AS institution_threshold, d.name AS division_name, dep.id AS x_department_id, dep.name AS department_name, dep.code AS department_code,
                    p.id AS x_program_id, p.name AS program_name, sem.id AS x_semester_id, sem.semester_number, ay.id AS x_academic_year_id, ay.name AS academic_year_name';
        return self::page($columns, $from, $params, 't.roll_number, t.full_name, t.id', function (array $rows) use ($faculty): array {
            $metrics = Metrics::forStudents($rows);
            return array_map(function (array $row) use ($metrics, $faculty): array {
                $last4 = mb_substr($row['prn'], -4);
                $common = ['classroom_display' => $last4 . ' — ' . $row['full_name'], 'attendance_summary' => Metrics::summary($metrics[(int) $row['id']])];
                if ($faculty) {
                    // Teaching staff never receive the full registration number.
                    return $common + ['id' => $row['id'], 'roll_number' => $row['roll_number'], 'last_4_prn' => $last4, 'full_name' => $row['full_name'],
                        'division' => $row['division_id'], 'division_name' => $row['division_name'], 'batch' => $row['batch'], 'status' => $row['status']];
                }
                foreach (['department', 'program', 'semester', 'academic_year'] as $name) {
                    $common["{$name}_id"] = $row["x_{$name}_id"];
                    unset($row["x_{$name}_id"]);
                }
                unset($row['institution_threshold']);
                return $common + self::shape($row);
            }, $rows);
        });
    }

    /** @return array<string,mixed> */
    public static function institution(): array
    {
        $row = null;
        try {
            $row = Db::row('SELECT * FROM institutions_institution WHERE id = ?', [Auth::user()['institution_id']]);
        } catch (ApiError) {
            // Public endpoint: the login page needs branding before anyone has signed in.
        }
        $row ??= Db::row("SELECT * FROM institutions_institution ORDER BY CASE WHEN code = 'GCOEK' THEN 0 ELSE 1 END, id LIMIT 1") ?? throw ApiError::notFound('No institution is configured.');
        $fields = ['id', 'name', 'code', 'slug', 'short_name', 'app_display_name', 'status_badge', 'active_department', 'semester_type', 'semester_number', 'academic_year',
            'session_start_date', 'session_end_date', 'footer_text', 'logo_url', 'brand_color', 'contact_email', 'contact_phone', 'website', 'default_attendance_status',
            'faculty_correction_window_hours', 'academic_calendar_type', 'status'];
        return array_intersect_key($row, array_flip($fields)) + ['statutory_attendance_threshold' => number_format((float) $row['statutory_attendance_threshold'], 2, '.', '')];
    }

    /** @return array<string,mixed> */
    public static function notifications(): array
    {
        $user = Auth::user();
        $scope = 'recipient_id = ? AND (institution_id = ? OR institution_id IS NULL)';
        $params = [$user['id'], $user['institution_id']];
        $totals = Db::row("SELECT COUNT(*) AS unread, COALESCE(SUM(CASE WHEN category = 'ACTION_REQUIRED' THEN 1 ELSE 0 END), 0) AS action FROM notifications_appnotification WHERE $scope AND is_read = ?", [...$params, false]);
        if (strtolower(Request::query('filter')) === 'unread') {
            $scope .= ' AND is_read = ?';
            $params[] = false;
        }
        if (($category = Request::query('category')) !== '') {
            $scope .= ' AND category = ?';
            $params[] = strtoupper($category);
        }
        $rows = Db::rows("SELECT * FROM notifications_appnotification WHERE $scope ORDER BY created_at DESC, id DESC LIMIT 50", $params);
        return [
            'success' => true, 'unread_count' => (int) $totals['unread'], 'action_required_count' => (int) $totals['action'],
            'total_count' => (int) Db::value("SELECT COUNT(*) FROM notifications_appnotification WHERE $scope", $params),
            'notifications' => array_map(fn (array $row): array => array_diff_key(self::shape($row), array_flip(['recipient', 'institution', 'dedup_key', 'updated_at']))
                + ['created_at_formatted' => Db::parse($row['created_at'])->format('Y-m-d H:i')], $rows),
        ];
    }

    /** @return array<string,mixed> */
    public static function markRead(?int $id = null): array
    {
        $user = Auth::user();
        $sql = 'UPDATE notifications_appnotification SET is_read = ?, read_at = ? WHERE recipient_id = ? AND is_read = ?';
        if ($id === null) {
            $count = Db::exec($sql, [true, Db::time(), $user['id'], false]);
            return ['success' => true, 'message' => "Marked $count notification(s) as read.", 'marked_count' => $count];
        }
        if (Db::value('SELECT 1 FROM notifications_appnotification WHERE id = ? AND recipient_id = ?', [$id, $user['id']]) === null) {
            throw ApiError::notFound('Notification not found or access denied.');
        }
        Db::exec("$sql AND id = ?", [true, Db::time(), $user['id'], false, $id]);
        return ['success' => true, 'message' => 'Notification marked as read.', 'notification_id' => $id];
    }
}
