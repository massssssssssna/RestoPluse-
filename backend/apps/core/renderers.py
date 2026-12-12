from decimal import Decimal

from rest_framework.renderers import JSONRenderer
from rest_framework.utils.encoders import JSONEncoder


class DecimalStringEncoder(JSONEncoder):
    """PKR and stock quantities travel as exact decimal strings, never floats."""

    def default(self, obj):
        if isinstance(obj, Decimal):
            return str(obj)
        return super().default(obj)


class ApiJSONRenderer(JSONRenderer):
    encoder_class = DecimalStringEncoder
