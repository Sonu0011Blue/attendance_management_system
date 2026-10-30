from django.urls import path
from .views import (
    CurrentInstitutionPublicView,
    InstitutionListView,
    InstitutionDetailView,
    InstitutionOnboardingView,
    InstitutionStatusToggleView,
    PlatformOverviewView,
    InstitutionSettingsView,
    InstitutionLogoUploadView,
)

urlpatterns = [
    # Public branding endpoint
    path('public/current/', CurrentInstitutionPublicView.as_view(), name='institution-public-current'),

    # Admin Settings & Branding Configuration
    path('settings/', InstitutionSettingsView.as_view(), name='institution-settings'),
    path('logo/', InstitutionLogoUploadView.as_view(), name='institution-logo-upload'),

    # Platform overview (Platform Admin only)
    path('platform/overview/', PlatformOverviewView.as_view(), name='platform-overview'),

    # Institution onboarding (Platform Admin only)
    path('onboard/', InstitutionOnboardingView.as_view(), name='institution-onboard'),

    # Institution list & detail
    path('', InstitutionListView.as_view(), name='institution-list'),
    path('<int:pk>/', InstitutionDetailView.as_view(), name='institution-detail'),
    path('<int:pk>/status/', InstitutionStatusToggleView.as_view(), name='institution-status-toggle'),
]
