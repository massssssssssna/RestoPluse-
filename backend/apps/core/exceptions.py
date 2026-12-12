from rest_framework import status
from rest_framework.exceptions import APIException


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Conflict."
    default_code = "CONFLICT"


class TenantAccessExpired(APIException):
    status_code = status.HTTP_403_FORBIDDEN
    default_detail = "This restaurant's access has expired. Please contact the platform owner to renew."
    default_code = "TENANT_ACCESS_EXPIRED"


class TenantSuspended(APIException):
    status_code = status.HTTP_403_FORBIDDEN
    default_detail = "This restaurant is suspended. Please contact the platform owner."
    default_code = "TENANT_SUSPENDED"


class BusinessRuleError(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "This action is not allowed."
    default_code = "RULE_VIOLATION"


class OffShift(APIException):
    status_code = status.HTTP_403_FORBIDDEN
    default_detail = "Start your shift first. Waiters can take orders and answer tables only while on shift."
    default_code = "OFF_SHIFT"
