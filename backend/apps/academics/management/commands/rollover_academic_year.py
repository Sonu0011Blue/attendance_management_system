"""
Management command to perform Academic Year Rollover and Student Promotion (TASK-P3-01).
Safely transitions active cohorts into the next semester/year without modifying or deleting
historical attendance records.
"""
import json
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from apps.academics.models import AcademicYear, Semester, Division
from apps.students.models import Student

class Command(BaseCommand):
    help = "Promotes active student cohorts across academic semesters/years with unambiguous division mapping."

    def add_arguments(self, parser):
        parser.add_argument(
            '--from-year-id',
            type=int,
            required=True,
            help='Source AcademicYear ID'
        )
        parser.add_argument(
            '--to-year-id',
            type=int,
            required=True,
            help='Target AcademicYear ID'
        )
        parser.add_argument(
            '--archive-graduates',
            action='store_true',
            default=True,
            help='Archive students reaching the maximum semester of their program (default: True)'
        )
        parser.add_argument(
            '--division-map-json',
            type=str,
            default=None,
            help='Optional JSON string mapping source division IDs to target division IDs: \'{"1": 5, "2": 6}\''
        )
        parser.add_argument(
            '--allow-unmapped-skip',
            action='store_true',
            default=False,
            help='If set, students with unmapped divisions are skipped rather than aborting the transaction.'
        )
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Simulate promotion process without saving changes to the database'
        )

    def handle(self, *args, **options):
        from_id = options['from_year_id']
        to_id = options['to_year_id']
        dry_run = options['dry_run']
        archive_graduates = options['archive_graduates']
        div_map_json = options['division_map_json']
        allow_unmapped_skip = options['allow_unmapped_skip']

        if from_id == to_id:
            raise CommandError("Source and Target AcademicYear IDs cannot be the same.")

        try:
            from_year = AcademicYear.objects.get(id=from_id)
        except AcademicYear.DoesNotExist:
            raise CommandError(f"Source AcademicYear ID {from_id} does not exist.")

        try:
            to_year = AcademicYear.objects.get(id=to_id)
        except AcademicYear.DoesNotExist:
            raise CommandError(f"Target AcademicYear ID {to_id} does not exist.")

        explicit_map = {}
        if div_map_json:
            try:
                raw_map = json.loads(div_map_json)
                explicit_map = {int(k): int(v) for k, v in raw_map.items()}
            except Exception as e:
                raise CommandError(f"Invalid JSON provided for --division-map-json: {e}")

        self.stdout.write(f"Initiating academic rollover: {from_year.name} -> {to_year.name}...")

        promoted_count = 0
        archived_count = 0
        skipped_count = 0
        errors = []

        source_students = list(
            Student.objects.filter(
                division__semester__academic_year=from_year,
                status='ACTIVE'
            ).select_related('division__semester__program', 'division__semester')
        )

        if not source_students:
            self.stdout.write(self.style.WARNING(f"No active students found in AcademicYear {from_year.name}."))

        with transaction.atomic():
            for student in source_students:
                curr_div = student.division
                curr_sem = curr_div.semester
                program = curr_sem.program
                max_sem = program.duration_years * 2
                next_sem_num = curr_sem.semester_number + 1

                if next_sem_num > max_sem:
                    # Student has completed the program duration
                    if archive_graduates:
                        if not dry_run:
                            student.status = 'ARCHIVED'
                            student.save(update_fields=['status', 'updated_at'])
                        archived_count += 1
                        self.stdout.write(f"Graduate: {student.full_name} ({student.prn}) -> ARCHIVED")
                    else:
                        skipped_count += 1
                else:
                    # Find target semester in target academic year
                    target_sem = Semester.objects.filter(
                        program=program,
                        academic_year=to_year,
                        semester_number=next_sem_num
                    ).first()

                    if not target_sem:
                        err = f"Target semester {next_sem_num} for program {program.code} does not exist in {to_year.name} for student {student.full_name} ({student.prn})."
                        if not allow_unmapped_skip:
                            errors.append(err)
                            continue
                        else:
                            self.stdout.write(self.style.WARNING(f"Skipping {student.full_name}: {err}"))
                            skipped_count += 1
                            continue

                    target_div = None
                    # 1. Check explicit division mapping first
                    if curr_div.id in explicit_map:
                        target_div_id = explicit_map[curr_div.id]
                        target_div = Division.objects.filter(id=target_div_id, semester=target_sem).first()
                        if not target_div:
                            err = f"Explicit mapping for division '{curr_div.name}' points to invalid division ID {target_div_id} in {target_sem}."
                            if not allow_unmapped_skip:
                                errors.append(err)
                                continue
                            else:
                                skipped_count += 1
                                continue

                    # 2. Match exactly by name within the target semester
                    if not target_div:
                        matching_divs = Division.objects.filter(
                            semester=target_sem,
                            name=curr_div.name
                        )
                        if matching_divs.count() == 1:
                            target_div = matching_divs.first()
                        elif matching_divs.count() > 1:
                            err = f"Ambiguous division mapping: multiple divisions named '{curr_div.name}' found in {target_sem}."
                            if not allow_unmapped_skip:
                                errors.append(err)
                                continue
                            else:
                                skipped_count += 1
                                continue

                    # 3. If still no unambiguous division, NEVER fall back to .first()!
                    if not target_div:
                        err = f"Unmapped division: no unambiguous match for division '{curr_div.name}' in target semester {target_sem}. Provide --division-map-json."
                        if not allow_unmapped_skip:
                            errors.append(err)
                            continue
                        else:
                            self.stdout.write(self.style.WARNING(f"Skipping {student.full_name}: {err}"))
                            skipped_count += 1
                            continue

                    if not dry_run:
                        student.division = target_div
                        student.save(update_fields=['division', 'updated_at'])
                    promoted_count += 1
                    self.stdout.write(f"Promoted: {student.full_name} ({curr_div.name} -> {target_div.name}, Sem {next_sem_num})")

            if errors:
                raise CommandError(
                    f"Rollover aborted due to {len(errors)} unmapped student/division error(s):\n" + "\n".join(f"- {e}" for e in errors)
                )

            if not dry_run and promoted_count + archived_count > 0:
                to_year.is_current = True
                to_year.save()
                from_year.is_current = False
                from_year.save()

        mode_str = "[DRY-RUN] " if dry_run else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"{mode_str}Rollover completed: {promoted_count} student(s) promoted, {archived_count} graduate(s) archived, {skipped_count} skipped."
            )
        )
