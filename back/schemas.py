from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)

class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    email: str
    password: str = Field(min_length=6)

class UserOut(Out):
    id: int
    username: str

class BoardOut(Out):
    id: int
    name: str
    kind: str
    children: list["BoardOut"] = []

class PostCreate(BaseModel):
    title: str = Field(min_length=3, max_length=150)
    body: str = Field(min_length=1)
    board_id: int
    user_id: int

class PostUpdate(BaseModel):
    title: str = Field(min_length=3, max_length=150)
    body: str = Field(min_length=1)

class CommentCreate(BaseModel):
    body: str = Field(min_length=1)
    user_id: int

class CommentOut(Out):
    id: int
    body: str
    created_at: datetime
    author: UserOut

class PostOut(Out):
    id: int
    title: str
    body: str
    created_at: datetime
    board_id: int
    author: UserOut

class PostDetail(PostOut):
    comments: list[CommentOut]

class ProfileCreate(BaseModel):
    board_id: int
    user_id: int
    age: int = Field(ge=14, le=90)
    gender: Literal["muški", "ženski", "drugo"]
    pace_sec_per_km: int = Field(ge=150, le=720)
    about: str = Field(max_length=1000)

class ProfileOut(Out):
    id: int
    board_id: int
    age: int
    gender: str
    pace_sec_per_km: int
    about: str
    created_at: datetime
    author: UserOut