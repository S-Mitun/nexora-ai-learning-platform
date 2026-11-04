"""Health and system status schemas."""

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Health check response schema."""

    status: str = Field(default="healthy", description="Application operational status")
    service: str = Field(..., description="Service name")
    version: str = Field(..., description="Service semantic version")
    environment: str = Field(..., description="Runtime environment")
    timestamp: str = Field(..., description="ISO 8601 server timestamp")


class ErrorDetail(BaseModel):
    """Detailed error object."""

    code: str = Field(..., description="Machine-readable error code")
    message: str = Field(..., description="Human-readable error description")


class ErrorResponse(BaseModel):
    """Standardized API error envelope."""

    error: ErrorDetail

